import {sql,type MigrateUpArgs,type MigrateDownArgs} from "@payloadcms/db-postgres"
export async function up({db}:MigrateUpArgs){
 await db.execute(sql`
 CREATE TYPE enum_transport_companies_provider AS ENUM ('manual','cdek');
 ALTER TABLE transport_companies ADD COLUMN provider enum_transport_companies_provider DEFAULT 'manual' NOT NULL;
 CREATE UNIQUE INDEX transport_single_cdek ON transport_companies(provider) WHERE provider='cdek';
 ALTER TABLE orders ADD COLUMN cdek jsonb, ADD COLUMN cdek_private jsonb;
 ALTER TABLE checkout_preferences ADD COLUMN cdek jsonb;
 CREATE TYPE enum_cdek_handover AS ENUM ('drop','collect');
 CREATE TYPE enum_cdek_kind AS ENUM ('1','2');
 CREATE TYPE enum_cdek_tariffs_method AS ENUM ('pickup_point','door_to_door');
 CREATE TYPE enum_cdek_approvals_state AS ENUM ('unchecked','allowed','denied');
 CREATE TABLE cdek (
 id serial PRIMARY KEY, pickup boolean DEFAULT false,door boolean DEFAULT false,calculate boolean DEFAULT false,manual boolean DEFAULT false,map boolean DEFAULT false,invoice boolean DEFAULT false,separate boolean DEFAULT false,
 origin numeric, region varchar,handover enum_cdek_handover,sender varchar,preparation varchar,kind enum_cdek_kind,verified boolean DEFAULT false,
 updated_at timestamptz(3),created_at timestamptz(3));
 CREATE UNIQUE INDEX single_cdek_settings ON cdek ((true));
 CREATE TABLE cdek_tariffs(id varchar PRIMARY KEY,_order integer NOT NULL,_parent_id integer NOT NULL REFERENCES cdek ON DELETE CASCADE,
 code numeric NOT NULL,name varchar NOT NULL,method enum_cdek_tariffs_method NOT NULL);
 CREATE TABLE cdek_tariffs_services(id varchar PRIMARY KEY,_order integer NOT NULL,_parent_id varchar NOT NULL REFERENCES cdek_tariffs ON DELETE CASCADE,
 code varchar NOT NULL,parameter varchar,goods boolean DEFAULT false);
 CREATE TABLE cdek_boxes(id varchar PRIMARY KEY,_order integer NOT NULL,_parent_id integer NOT NULL REFERENCES cdek ON DELETE CASCADE,
 key varchar NOT NULL,name varchar NOT NULL,archived boolean DEFAULT false,length numeric NOT NULL,width numeric NOT NULL,height numeric NOT NULL,inside varchar,tare numeric NOT NULL,"limit" numeric);
 CREATE TABLE cdek_profiles(id varchar PRIMARY KEY,_order integer NOT NULL,_parent_id integer NOT NULL REFERENCES cdek ON DELETE CASCADE,
 key varchar NOT NULL,name varchar NOT NULL,archived boolean DEFAULT false,kg numeric,individual varchar,repeat boolean DEFAULT false,separate boolean DEFAULT false,manual boolean DEFAULT false);
 CREATE TABLE cdek_profiles_ranges(id varchar PRIMARY KEY,_order integer NOT NULL,_parent_id varchar NOT NULL REFERENCES cdek_profiles ON DELETE CASCADE,
 min numeric NOT NULL,max numeric NOT NULL,box varchar NOT NULL,fixed numeric,filler numeric);
 CREATE TABLE cdek_approvals(id varchar PRIMARY KEY,_order integer NOT NULL,_parent_id integer NOT NULL REFERENCES cdek ON DELETE CASCADE,
 product_id integer NOT NULL UNIQUE REFERENCES products ON DELETE CASCADE,state enum_cdek_approvals_state NOT NULL DEFAULT 'unchecked',basis varchar,profile varchar,actor varchar,at timestamptz(3));
 `)
}
export async function down({db}:MigrateDownArgs){
 await db.execute(sql`
 DO $$ BEGIN IF EXISTS (SELECT 1 FROM orders WHERE cdek IS NOT NULL OR cdek_private IS NOT NULL) THEN
 RAISE EXCEPTION 'Cannot remove CDEK order history'; END IF; END $$;
 DROP TABLE cdek_approvals,cdek_profiles_ranges,cdek_profiles,cdek_boxes,cdek_tariffs_services,cdek_tariffs,cdek;
 ALTER TABLE checkout_preferences DROP COLUMN cdek;
 ALTER TABLE orders DROP COLUMN cdek,DROP COLUMN cdek_private;
 ALTER TABLE transport_companies DROP COLUMN provider;
 DROP TYPE enum_cdek_approvals_state,enum_cdek_tariffs_method,enum_cdek_kind,enum_cdek_handover,enum_transport_companies_provider;
 `)
}
