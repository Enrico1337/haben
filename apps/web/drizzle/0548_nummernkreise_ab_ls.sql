CREATE TABLE "delivery_note_number_counters" (
	"year" smallint NOT NULL,
	"last" integer NOT NULL,
	"contact_id" uuid,
	CONSTRAINT "delivery_note_number_counters_year_contact_id_unique" UNIQUE NULLS NOT DISTINCT("year","contact_id"),
	CONSTRAINT "delivery_note_number_counters_shared" CHECK ("delivery_note_number_counters"."contact_id" is null)
);
--> statement-breakpoint
CREATE TABLE "order_confirmation_number_counters" (
	"year" smallint NOT NULL,
	"last" integer NOT NULL,
	"contact_id" uuid,
	CONSTRAINT "order_confirmation_number_counters_year_contact_id_unique" UNIQUE NULLS NOT DISTINCT("year","contact_id"),
	CONSTRAINT "order_confirmation_number_counters_shared" CHECK ("order_confirmation_number_counters"."contact_id" is null)
);
--> statement-breakpoint
ALTER TABLE "delivery_notes" DROP CONSTRAINT "delivery_notes_number_year";--> statement-breakpoint
ALTER TABLE "order_confirmations" DROP CONSTRAINT "order_confirmations_number_year";--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "order_confirmation_number_format" text DEFAULT 'AB-{JJJJ}-{NNN}' NOT NULL;--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "order_confirmation_counter_running" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "company" ADD COLUMN "delivery_note_counter_running" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "delivery_note_number_counters" ADD CONSTRAINT "delivery_note_number_counters_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_confirmation_number_counters" ADD CONSTRAINT "order_confirmation_number_counters_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_notes" ADD CONSTRAINT "delivery_notes_number_circle" CHECK (("delivery_notes"."number_year" = 0 or "delivery_notes"."number_year" = extract(year from "delivery_notes"."issue_date")) and "delivery_notes"."number_counter" > 0);--> statement-breakpoint
ALTER TABLE "order_confirmations" ADD CONSTRAINT "order_confirmations_number_circle" CHECK (("order_confirmations"."number_year" = 0 or "order_confirmations"."number_year" = extract(year from "order_confirmations"."issue_date")) and "order_confirmations"."number_counter" > 0);