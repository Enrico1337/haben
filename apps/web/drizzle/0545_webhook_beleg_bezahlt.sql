CREATE TABLE "webhook_beleg_bezahlt" (
	"document_id" uuid PRIMARY KEY NOT NULL,
	"gemeldet_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "webhook_beleg_bezahlt" ADD CONSTRAINT "webhook_beleg_bezahlt_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;