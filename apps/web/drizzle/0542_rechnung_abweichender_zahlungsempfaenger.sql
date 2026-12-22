-- Abtretungsangaben an der Rechnung. Festgeschriebene Zeilen und die Formate 0–4 bleiben unverändert.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
SELECT haben_migration_begin();
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "factoring" jsonb;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_factoring_ueberweisung" CHECK ("invoices"."factoring" is null or ("invoices"."kind" = 'rechnung' and "invoices"."payment_method" = 'ueberweisung'));
--> statement-breakpoint
-- Format 5 übernimmt dieselben Kindtabellen und zusätzlich die Abtretungsangaben.
DO $$
DECLARE
  spec jsonb := '{
    "tabelle": "invoices",
    "teile": [
      {"tabelle": "invoice_lines", "fk": "invoice_id", "reihenfolge": ["id"]},
      {"tabelle": "invoice_taxes", "fk": "invoice_id", "reihenfolge": ["rate"]},
      {"tabelle": "invoice_attachments", "fk": "invoice_id", "reihenfolge": ["id"]}
    ]
  }';
BEGIN
  EXECUTE haben_seal_builder_sql('haben_doc_invoices_5', spec);
  PERFORM haben_seal_format('invoices', 'haben_doc_invoices_5', haben_seal_paths('invoices', spec));
END;
$$;
--> statement-breakpoint
SELECT haben_migration_check();
