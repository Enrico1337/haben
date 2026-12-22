-- Custom SQL migration file, put your code below! --
-- Zählertabellen der Auftragsbestätigungen und Lieferscheine (#3610) wie quote_number_counters (0044, 0201): Zähler
-- dürfen nicht sinken, jede Änderung steht im Audit-Log, TRUNCATE ist gesperrt. Danach beginnt jeder Jahreskreis hinter
-- der höchsten schon vergebenen Nummer, damit die nächste Nummer dieselbe bleibt wie bisher.
SELECT set_config('haben.actor', 'system:migration', true);
--> statement-breakpoint
CREATE TRIGGER order_confirmation_number_counters_monotonic BEFORE UPDATE OR DELETE ON order_confirmation_number_counters
  FOR EACH ROW EXECUTE FUNCTION haben_counter_monotonic();
--> statement-breakpoint
CREATE TRIGGER order_confirmation_number_counters_audit AFTER INSERT OR UPDATE ON order_confirmation_number_counters
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER order_confirmation_number_counters_no_truncate BEFORE TRUNCATE ON order_confirmation_number_counters
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
--> statement-breakpoint
CREATE TRIGGER delivery_note_number_counters_monotonic BEFORE UPDATE OR DELETE ON delivery_note_number_counters
  FOR EACH ROW EXECUTE FUNCTION haben_counter_monotonic();
--> statement-breakpoint
CREATE TRIGGER delivery_note_number_counters_audit AFTER INSERT OR UPDATE ON delivery_note_number_counters
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER delivery_note_number_counters_no_truncate BEFORE TRUNCATE ON delivery_note_number_counters
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
--> statement-breakpoint
INSERT INTO order_confirmation_number_counters (year, last)
  SELECT number_year, max(number_counter) FROM order_confirmations GROUP BY number_year;
--> statement-breakpoint
INSERT INTO delivery_note_number_counters (year, last)
  SELECT number_year, max(number_counter) FROM delivery_notes GROUP BY number_year;
