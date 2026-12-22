-- GbR (#2541): Posten im Sonderbetrieb dürfen gelöscht werden. Das Änderungsprotokoll hält sie fest.
CREATE TRIGGER gbr_special_items_audit AFTER INSERT OR UPDATE OR DELETE ON gbr_special_items
  FOR EACH ROW EXECUTE FUNCTION haben_audit();
--> statement-breakpoint
CREATE TRIGGER gbr_special_items_no_truncate BEFORE TRUNCATE ON gbr_special_items
  FOR EACH STATEMENT EXECUTE FUNCTION haben_reject_truncate();
