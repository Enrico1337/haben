ALTER TABLE "contacts" ADD COLUMN "external_source" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "external_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_external_ref" ON "contacts" USING btree ("external_source","external_id");--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_external_ref_pair" CHECK (("contacts"."external_source" is null) = ("contacts"."external_id" is null));