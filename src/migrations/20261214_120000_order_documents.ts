import { type MigrateDownArgs, type MigrateUpArgs, sql } from "@payloadcms/db-postgres";
import { orderSnapshot } from "../modules/order-documents/server/order.ts";

export async function up({ db }: MigrateUpArgs): Promise<void> {
	await db.execute(sql`
		ALTER TABLE orders ADD COLUMN document_owner_version integer NOT NULL DEFAULT 0;
		CREATE FUNCTION invalidate_order_document_owner() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			NEW.document_owner_version := OLD.document_owner_version + 1;
			RETURN NEW;
		END;
		$$;
		CREATE TRIGGER invalidate_order_document_owner BEFORE UPDATE ON orders FOR EACH ROW
			WHEN (OLD.user_id IS DISTINCT FROM NEW.user_id)
			EXECUTE FUNCTION invalidate_order_document_owner();

		CREATE SEQUENCE order_document_confirmation_seq;
		ALTER TABLE order_invoice_attempts
			ADD COLUMN confirmation_sequence bigint,
			ADD COLUMN document_owner_id integer REFERENCES users(id) ON DELETE SET NULL,
			ADD COLUMN document_owner_version integer;
		WITH old_attempts AS MATERIALIZED (
			SELECT id, row_number() OVER (ORDER BY created_at, id) AS position
			FROM order_invoice_attempts
		)
		UPDATE order_invoice_attempts a SET confirmation_sequence = x.position
		FROM old_attempts x WHERE x.id = a.id;
		SELECT setval('order_document_confirmation_seq',
			COALESCE((SELECT max(confirmation_sequence) + 1 FROM order_invoice_attempts), 1), false);
		ALTER TABLE order_invoice_attempts ALTER COLUMN confirmation_sequence SET NOT NULL,
			ALTER COLUMN confirmation_sequence SET DEFAULT nextval('order_document_confirmation_seq');

		ALTER TABLE order_invoices DROP CONSTRAINT order_invoices_size_check;
		ALTER TABLE order_invoices
			ADD COLUMN kind text NOT NULL DEFAULT 'invoice'
				CHECK (kind IN ('invoice', 'act', 'upd', 'waybill', 'other', 'legacy')),
			ADD CONSTRAINT order_invoices_size_check CHECK (
				size BETWEEN 1 AND CASE WHEN kind = 'legacy' THEN 52428800 ELSE 10485760 END),
			ADD COLUMN title text,
			ADD COLUMN upload_owner_version integer NOT NULL DEFAULT 0,
			ADD COLUMN document_group uuid,
			ADD COLUMN replaces_id uuid,
			ADD COLUMN confirmation_sequence bigint,
			ADD COLUMN version_number integer CHECK (version_number > 0),
			ADD COLUMN publication_sequence bigint,
			ADD COLUMN publication_owner_id integer REFERENCES users(id) ON DELETE SET NULL,
			ADD COLUMN publication_owner_version integer,
			ADD COLUMN publication_snapshot text,
			ADD COLUMN published_at timestamptz,
			ADD COLUMN published_by integer,
			ADD COLUMN revoked_at timestamptz,
			ADD COLUMN revoked_by integer,
			ADD COLUMN notify_pending boolean NOT NULL DEFAULT false,
			ADD COLUMN legacy_media_id integer,
			ADD CONSTRAINT order_document_group_check CHECK (
				(kind IN ('invoice','legacy')) = (document_group IS NULL)),
			ADD CONSTRAINT order_legacy_document_media_check CHECK (
				(kind = 'legacy') = (legacy_media_id IS NOT NULL));
		CREATE UNIQUE INDEX order_invoice_version_number_idx ON order_invoices (order_id, version_number)
			WHERE kind = 'invoice' AND version_number IS NOT NULL;
		CREATE UNIQUE INDEX closing_document_version_number_idx ON order_invoices (document_group, version_number)
			WHERE document_group IS NOT NULL AND version_number IS NOT NULL;
		CREATE UNIQUE INDEX order_document_publication_sequence_idx ON order_invoices (publication_sequence)
			WHERE publication_sequence IS NOT NULL;
		CREATE INDEX order_document_versions_idx
			ON order_invoices (order_id, kind, document_group, publication_sequence DESC)
			WHERE publication_sequence IS NOT NULL;
		CREATE INDEX order_document_owner_idx ON order_invoices (publication_owner_id, order_id)
			WHERE publication_owner_id IS NOT NULL AND revoked_at IS NULL AND deleted_at IS NULL;
		CREATE INDEX order_document_notification_idx ON order_invoices (publication_sequence)
			WHERE notify_pending;
		CREATE UNIQUE INDEX order_legacy_document_file_idx ON order_invoices (order_id, legacy_media_id)
			WHERE legacy_media_id IS NOT NULL;

		-- An old confirmation carried no owner ID. A matching order revision and
		-- snapshot establish an unchanged order. Uncertain versions stay with staff.
		WITH current_orders AS MATERIALIZED (
			SELECT o.id, o.user_id, o.document_owner_version, o.updated_at, o.recipient_email,
				${orderSnapshot} AS snapshot FROM orders o
			WHERE EXISTS (
				SELECT 1 FROM order_invoices i JOIN order_invoice_attempts a ON a.invoice_id = i.id
				WHERE i.order_id = o.id AND a.smtp_status IN ('accepted', 'unknown', 'sending')
			)
		)
		UPDATE order_invoice_attempts a SET document_owner_id = o.user_id,
			document_owner_version = o.document_owner_version
		FROM order_invoices i JOIN current_orders o ON o.id = i.order_id
		WHERE a.invoice_id = i.id AND o.user_id IS NOT NULL AND a.order_version = o.updated_at
			AND a.order_snapshot = o.snapshot AND a.recipient_email = o.recipient_email;

		WITH first_intentions AS (
			SELECT invoice_id, min(confirmation_sequence) AS position
			FROM order_invoice_attempts GROUP BY invoice_id
		), invoice_numbers AS (
			SELECT x.invoice_id, x.position,
				row_number() OVER (PARTITION BY i.order_id ORDER BY x.position)::integer AS revision
			FROM first_intentions x JOIN order_invoices i ON i.id = x.invoice_id
		)
		UPDATE order_invoices i SET confirmation_sequence = x.position, version_number = x.revision
		FROM invoice_numbers x WHERE i.id = x.invoice_id;

		WITH first_acceptance AS (
			SELECT DISTINCT ON (invoice_id)
				invoice_id, confirmation_sequence, document_owner_id, document_owner_version,
				order_snapshot, sent_at
			FROM order_invoice_attempts WHERE smtp_status = 'accepted'
			ORDER BY invoice_id, confirmation_sequence
		)
		UPDATE order_invoices i SET publication_sequence = i.confirmation_sequence,
			publication_owner_id = a.document_owner_id, publication_owner_version = a.document_owner_version,
			publication_snapshot = a.order_snapshot, published_at = a.sent_at
		FROM first_acceptance a WHERE a.invoice_id = i.id;

		-- Permanent reservations keep old Media URLs closed even after unlinking.
		CREATE TABLE order_private_media (
			media_id integer PRIMARY KEY,
			filenames text[] NOT NULL,
			shared boolean NOT NULL DEFAULT false
		);
		CREATE INDEX order_private_media_filenames_idx ON order_private_media USING gin (filenames);
		CREATE TABLE order_legacy_document_sources (
			order_id integer NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
			media_id integer NOT NULL REFERENCES order_private_media(media_id),
			owner_id integer REFERENCES users(id) ON DELETE SET NULL,
			owner_version integer NOT NULL,
			PRIMARY KEY (order_id, media_id)
		);
		CREATE INDEX order_legacy_document_media_idx ON order_legacy_document_sources (media_id);
		CREATE FUNCTION reserve_order_private_media(file_id integer) RETURNS void LANGUAGE sql AS $$
			INSERT INTO order_private_media (media_id, filenames)
			SELECT id, array_remove(ARRAY[filename, sizes_thumbnail_filename, sizes_card_filename,
				sizes_full_filename]::text[], NULL)
			FROM media WHERE id = file_id
			ON CONFLICT (media_id) DO UPDATE SET filenames = order_private_media.filenames || EXCLUDED.filenames
			WHERE NOT order_private_media.filenames @> EXCLUDED.filenames;
		$$;
		SELECT reserve_order_private_media(file_id)
		FROM (SELECT DISTINCT payment_invoice_file_id AS file_id FROM orders
			WHERE payment_invoice_file_id IS NOT NULL) files;
		INSERT INTO order_legacy_document_sources (order_id, media_id, owner_id, owner_version)
		SELECT id, payment_invoice_file_id, user_id, document_owner_version
		FROM orders WHERE payment_invoice_file_id IS NOT NULL;
		UPDATE order_private_media p SET shared = true
		WHERE (SELECT count(*) FROM order_legacy_document_sources s WHERE s.media_id = p.media_id) > 1;
		CREATE FUNCTION reserve_order_legacy_document() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			IF NEW.payment_invoice_file_id IS NOT NULL THEN
				PERFORM reserve_order_private_media(NEW.payment_invoice_file_id);
				INSERT INTO order_legacy_document_sources (order_id, media_id, owner_id, owner_version)
				VALUES (NEW.id, NEW.payment_invoice_file_id, NEW.user_id, NEW.document_owner_version)
				ON CONFLICT DO NOTHING;
				UPDATE order_private_media SET shared = true
				WHERE media_id = NEW.payment_invoice_file_id AND NOT shared AND EXISTS (
					SELECT 1 FROM order_legacy_document_sources s WHERE s.media_id = NEW.payment_invoice_file_id
						AND s.order_id <> NEW.id
				);
			END IF;
			RETURN NEW;
		END;
		$$;
		CREATE TRIGGER reserve_order_legacy_document AFTER INSERT OR UPDATE OF payment_invoice_file_id
			ON orders FOR EACH ROW EXECUTE FUNCTION reserve_order_legacy_document();
		CREATE FUNCTION reserve_updated_order_media() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			IF EXISTS (SELECT 1 FROM order_private_media WHERE media_id = NEW.id) THEN
				PERFORM reserve_order_private_media(NEW.id);
			END IF;
			RETURN NEW;
		END;
		$$;
		CREATE TRIGGER reserve_updated_order_media AFTER UPDATE OF filename, sizes_thumbnail_filename,
			sizes_card_filename, sizes_full_filename ON media FOR EACH ROW
			EXECUTE FUNCTION reserve_updated_order_media();
	`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
	await db.execute(sql`
		DO $$ BEGIN
			IF EXISTS (SELECT 1 FROM order_invoices WHERE kind NOT IN ('invoice','legacy')) THEN
				RAISE EXCEPTION 'Export the closing documents and their publication history before reverting this migration';
			END IF;
		END $$;
		DELETE FROM order_invoices WHERE kind = 'legacy';
		DROP TRIGGER reserve_updated_order_media ON media;
		DROP FUNCTION reserve_updated_order_media();
		DROP TRIGGER reserve_order_legacy_document ON orders;
		DROP FUNCTION reserve_order_legacy_document();
		DROP FUNCTION reserve_order_private_media(integer);
		DROP TABLE order_legacy_document_sources, order_private_media;
		DROP INDEX order_invoice_version_number_idx, closing_document_version_number_idx,
			order_document_publication_sequence_idx, order_document_versions_idx,
			order_document_owner_idx, order_document_notification_idx, order_legacy_document_file_idx;
		ALTER TABLE order_invoices DROP CONSTRAINT order_invoices_size_check, DROP COLUMN kind, DROP COLUMN title, DROP COLUMN document_group,
			DROP COLUMN replaces_id, DROP COLUMN confirmation_sequence, DROP COLUMN version_number, DROP COLUMN publication_sequence, DROP COLUMN publication_owner_id,
			DROP COLUMN publication_owner_version, DROP COLUMN publication_snapshot,
			DROP COLUMN published_at, DROP COLUMN published_by, DROP COLUMN upload_owner_version, DROP COLUMN revoked_at, DROP COLUMN revoked_by,
			DROP COLUMN notify_pending, DROP COLUMN legacy_media_id;
		ALTER TABLE order_invoices ADD CONSTRAINT order_invoices_size_check CHECK (size BETWEEN 1 AND 10485760);
		ALTER TABLE order_invoice_attempts DROP COLUMN confirmation_sequence, DROP COLUMN document_owner_id,
			DROP COLUMN document_owner_version;
		DROP SEQUENCE order_document_confirmation_seq;
		DROP TRIGGER invalidate_order_document_owner ON orders;
		DROP FUNCTION invalidate_order_document_owner();
		ALTER TABLE orders DROP COLUMN document_owner_version;
	`);
}
