CREATE TABLE "webhook_rechnung_zahlung" (
	"invoice_id" uuid PRIMARY KEY NOT NULL,
	"zeilen" integer NOT NULL,
	"gemeldet_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "webhook_rechnung_zahlung" ADD CONSTRAINT "webhook_rechnung_zahlung_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;