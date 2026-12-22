CREATE TABLE "gbr_special_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_number" integer NOT NULL,
	"date" date NOT NULL,
	"kind" text NOT NULL,
	"subkind" text,
	"amount" bigint NOT NULL,
	"text" text NOT NULL,
	"document_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gbr_special_items_kind" CHECK ("gbr_special_items"."kind" in ('einnahme', 'ausgabe', 'verguetung')),
	CONSTRAINT "gbr_special_items_subkind" CHECK (("gbr_special_items"."kind" = 'verguetung' and "gbr_special_items"."subkind" is not null and "gbr_special_items"."subkind" in ('taetigkeit', 'darlehen', 'unbeweglich', 'beweglich', 'rechte')) or ("gbr_special_items"."kind" = 'ausgabe' and ("gbr_special_items"."subkind" is null or "gbr_special_items"."subkind" = 'zinsen')) or ("gbr_special_items"."kind" = 'einnahme' and "gbr_special_items"."subkind" is null)),
	CONSTRAINT "gbr_special_items_amount" CHECK ("gbr_special_items"."amount" between 1 and 100000000000),
	CONSTRAINT "gbr_special_items_text" CHECK (char_length(trim("gbr_special_items"."text")) between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "gbr_special_items" ADD CONSTRAINT "gbr_special_items_partner_number_gbr_partners_id_fk" FOREIGN KEY ("partner_number") REFERENCES "public"."gbr_partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gbr_special_items" ADD CONSTRAINT "gbr_special_items_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gbr_special_items_date" ON "gbr_special_items" USING btree ("date");