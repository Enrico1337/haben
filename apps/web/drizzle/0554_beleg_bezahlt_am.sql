-- documents.paid_at (#3625), „Bezahlt am“ am Beleg; ohne set_config stünde die neue seal_formats-Zeile ohne Akteur im Audit-Log.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
SELECT haben_migration_begin();--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "paid_at" date;--> statement-breakpoint
-- Neue Spalte an documents (#3625): Format 5 der Art documents liest sie, mit denselben Teilen wie Format 4 (0541).
-- Festgeschriebene Belege behalten NULL; ihre Siegel bleiben in Format 4 (docs/entwicklung.md, Versiegelte Tabellen ändern).
DO $$
DECLARE
  spec jsonb := jsonb_build_object('art', 'documents', 'tabelle', 'documents', 'teile', jsonb_build_array(
    jsonb_build_object('tabelle', 'document_amounts', 'fk', 'document_id', 'reihenfolge', jsonb_build_array('id')),
    jsonb_build_object('tabelle', 'document_splits', 'fk', 'document_id', 'reihenfolge', jsonb_build_array('position'))));
BEGIN
  EXECUTE haben_seal_builder_sql('haben_doc_documents_5', spec);
  PERFORM haben_seal_format('documents', 'haben_doc_documents_5', haben_seal_paths('documents', spec));
END;
$$;
--> statement-breakpoint
SELECT haben_migration_check();
--> statement-breakpoint
SELECT set_config('haben.actor', '', true);
