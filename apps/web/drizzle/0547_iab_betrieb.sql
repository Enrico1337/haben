-- IAB je Betrieb (#484): iab_abzuege.betrieb_id (null = Rückfall-Betrieb bzw. ohne Betriebe); die Tabelle ist auditiert, nicht versiegelt.
ALTER TABLE "iab_abzuege" ADD COLUMN "betrieb_id" uuid;--> statement-breakpoint
ALTER TABLE "iab_abzuege" ADD CONSTRAINT "iab_abzuege_betrieb_id_betriebe_id_fk" FOREIGN KEY ("betrieb_id") REFERENCES "public"."betriebe"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "iab_abzuege_betrieb_idx" ON "iab_abzuege" USING btree ("betrieb_id");