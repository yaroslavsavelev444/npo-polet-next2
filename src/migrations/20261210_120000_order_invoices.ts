import { type MigrateDownArgs, type MigrateUpArgs, sql } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
	await db.execute(sql`
		CREATE TABLE staff_mailboxes (
			admin_id integer PRIMARY KEY REFERENCES admins(id) ON DELETE CASCADE,
			email text NOT NULL UNIQUE,
			encrypted_password text NOT NULL,
			revision uuid NOT NULL,
			enabled boolean NOT NULL DEFAULT true,
			smtp_ok boolean,
			imap_ok boolean,
			checked_at timestamptz,
			updated_at timestamptz NOT NULL DEFAULT now()
		);
		CREATE TABLE staff_mail_activity (
			id bigserial PRIMARY KEY,
			admin_id integer NOT NULL,
			actor_id integer,
			action text NOT NULL,
			created_at timestamptz NOT NULL DEFAULT now()
		);
		CREATE INDEX staff_mail_activity_limit_idx
			ON staff_mail_activity (admin_id, action, created_at DESC);

		CREATE TABLE order_invoices (
			id uuid PRIMARY KEY,
			order_id integer NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
			name text NOT NULL,
			mime text NOT NULL,
			size integer NOT NULL CHECK (size BETWEEN 1 AND 10485760),
			content bytea,
			deleted_at timestamptz,
			digest text NOT NULL,
			order_snapshot text NOT NULL,
			uploaded_by integer NOT NULL,
			uploader_name text NOT NULL,
			uploaded_at timestamptz NOT NULL DEFAULT now(),
			CHECK ((deleted_at IS NULL AND content IS NOT NULL AND octet_length(content) = size)
				OR (deleted_at IS NOT NULL AND content IS NULL))
		);
		CREATE INDEX order_invoices_order_idx ON order_invoices (order_id, uploaded_at DESC);

		CREATE TABLE order_invoice_attempts (
			id uuid PRIMARY KEY,
			invoice_id uuid NOT NULL REFERENCES order_invoices(id) ON DELETE CASCADE,
			sender_id integer NOT NULL,
			sender_name text NOT NULL,
			sender_email text NOT NULL,
			recipient_email text,
			order_version timestamptz NOT NULL,
			order_snapshot text NOT NULL,
			subject text NOT NULL,
			comment text,
			message_id text NOT NULL UNIQUE,
			created_at timestamptz NOT NULL DEFAULT now(),
			smtp_status text NOT NULL CHECK (smtp_status IN ('sending','accepted','failed','unknown')),
			smtp_error text,
			sent_at timestamptz,
			imap_status text CHECK (imap_status IN ('saving','saved','failed','pending')),
			imap_error text,
			imap_started_at timestamptz,
			imap_attempts integer NOT NULL DEFAULT 0,
			raw_message bytea
		);
		CREATE INDEX order_invoice_attempts_history_idx
			ON order_invoice_attempts (invoice_id, created_at DESC, id);
		CREATE INDEX order_invoice_attempts_archive_idx ON order_invoice_attempts (sent_at)
			WHERE smtp_status = 'accepted' AND imap_status IS DISTINCT FROM 'saved' AND raw_message IS NOT NULL;
		CREATE UNIQUE INDEX order_invoice_attempts_unresolved_idx
			ON order_invoice_attempts (invoice_id) WHERE smtp_status IN ('sending','unknown');

		CREATE FUNCTION audit_staff_mailbox_delete() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			INSERT INTO staff_mail_activity (admin_id, actor_id, action)
			SELECT OLD.id, NULL, 'account_deleted' FROM staff_mailboxes WHERE admin_id = OLD.id;
			RETURN OLD;
		END;
		$$;
		CREATE TRIGGER audit_staff_mailbox_account_delete BEFORE DELETE ON admins
			FOR EACH ROW
			EXECUTE FUNCTION audit_staff_mailbox_delete();

		CREATE FUNCTION redact_order_invoice_mail() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			UPDATE order_invoice_attempts AS attempt
			SET recipient_email = NULL, comment = NULL, raw_message = NULL,
				imap_error = CASE WHEN imap_status IN ('pending', 'saving') THEN 'Копия недоступна после обезличивания заказа.' ELSE imap_error END,
				imap_status = CASE WHEN imap_status IN ('pending', 'saving') THEN 'failed' ELSE imap_status END
			FROM order_invoices AS invoice
			WHERE invoice.id = attempt.invoice_id AND invoice.order_id = NEW.id;
			RETURN NEW;
		END;
		$$;
		CREATE TRIGGER redact_invoice_mail_on_order_anonymization
			AFTER UPDATE ON orders FOR EACH ROW
			WHEN (NEW.user_id IS NULL
				AND NEW.recipient_email = concat('deleted-order-', NEW.id, '@example.invalid')
				AND OLD.recipient_email IS DISTINCT FROM NEW.recipient_email)
			EXECUTE FUNCTION redact_order_invoice_mail();
	`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
	await db.execute(sql`
		DROP TRIGGER redact_invoice_mail_on_order_anonymization ON orders;
		DROP FUNCTION redact_order_invoice_mail();
		DROP TRIGGER audit_staff_mailbox_account_delete ON admins;
		DROP FUNCTION audit_staff_mailbox_delete();
		DROP TABLE order_invoice_attempts, order_invoices, staff_mail_activity, staff_mailboxes;
	`);
}
