-- Revisionen von Angeboten (#1570); ohne set_config stünde die neue seal_formats-Zeile ohne Akteur im Audit-Log.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
SELECT haben_migration_begin();--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "revision" smallint;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "replaces_quote_id" uuid;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_replaces_quote_id_quotes_id_fk" FOREIGN KEY ("replaces_quote_id") REFERENCES "public"."quotes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_replaces_quote_id_unique" UNIQUE("replaces_quote_id");--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_revision" CHECK (("quotes"."revision" is null) = ("quotes"."replaces_quote_id" is null) and coalesce("quotes"."revision" >= 2, true));--> statement-breakpoint
-- Neue Spalten an quotes: Format 2 der Art quotes liest sie, mit denselben Teilen wie Format 1 (0480). Festgeschriebene
-- Angebote behalten NULL; ihre Siegel bleiben in Format 1 (docs/entwicklung.md, Versiegelte Tabellen ändern).
DO $$
DECLARE
  spec jsonb := jsonb_build_object('art', 'quotes', 'tabelle', 'quotes',
    'ohne', jsonb_build_array('decision', 'decided_at', 'invoice_id', 'updated_at'),
    'teile', jsonb_build_array(
      jsonb_build_object('tabelle', 'quote_lines', 'fk', 'quote_id', 'reihenfolge', jsonb_build_array('id')),
      jsonb_build_object('tabelle', 'quote_attachments', 'fk', 'quote_id', 'reihenfolge', jsonb_build_array('id'))));
BEGIN
  EXECUTE haben_seal_builder_sql('haben_doc_quotes_2', spec);
  PERFORM haben_seal_format('quotes', 'haben_doc_quotes_2', haben_seal_paths('quotes', spec));
END;
$$;
--> statement-breakpoint
SELECT haben_migration_check();
--> statement-breakpoint
SELECT set_config('haben.actor', '', true);
