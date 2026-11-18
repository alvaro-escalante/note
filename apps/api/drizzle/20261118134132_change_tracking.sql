CREATE FUNCTION lock_notex_changes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(230412, 2);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION stamp_notex_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.version := CASE WHEN TG_OP = 'INSERT' THEN 1 ELSE OLD.version + 1 END;
  NEW.updated_at := clock_timestamp();
  NEW.server_seq := nextval('server_change_seq');
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DO $$
DECLARE
  relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['sections', 'folders', 'notes', 'tags', 'smart_folders', 'attachments', 'user_settings'] LOOP
    EXECUTE format('CREATE TRIGGER lock_changes BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH STATEMENT EXECUTE FUNCTION lock_notex_changes()', relation);
    EXECUTE format('CREATE TRIGGER stamp_change BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION stamp_notex_change()', relation);
  END LOOP;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER lock_changes BEFORE INSERT ON purged_notes FOR EACH STATEMENT EXECUTE FUNCTION lock_notex_changes();
