-- RPC cho phép nhân viên kho (authenticated cùng company_id) cập nhật modules.position_notes
-- trên bảng systems một cách an toàn mà không cần quyền UPDATE toàn bảng systems.

CREATE OR REPLACE FUNCTION public.update_position_notes(
    p_system_code text,
    p_position_ids text[],
    p_action text,
    p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_uid uuid;
    v_company_id uuid;
    v_is_super_admin boolean;
    v_system_id uuid;
    v_modules jsonb;
    v_notes jsonb;
    v_pid text;
    v_trimmed_note text;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    v_company_id := public.get_user_company_id();
    v_is_super_admin := ((auth.jwt() ->> 'email') = 'tungdibui2609@gmail.com');

    SELECT s.id, COALESCE(s.modules, '{}'::jsonb)
    INTO v_system_id, v_modules
    FROM public.systems s
    WHERE s.code = p_system_code
      AND (v_is_super_admin OR v_company_id IS NULL OR s.company_id = v_company_id)
    LIMIT 1;

    IF v_system_id IS NULL THEN
        RAISE EXCEPTION 'System not found or access denied';
    END IF;

    IF jsonb_typeof(v_modules) <> 'object' THEN
        v_modules := '{}'::jsonb;
    END IF;

    v_notes := COALESCE(v_modules -> 'position_notes', '{}'::jsonb);
    IF jsonb_typeof(v_notes) <> 'object' THEN
        v_notes := '{}'::jsonb;
    END IF;

    IF p_action = 'clear' THEN
        v_notes := '{}'::jsonb;
    ELSIF p_action = 'remove' THEN
        IF p_position_ids IS NOT NULL THEN
            FOREACH v_pid IN ARRAY p_position_ids LOOP
                v_notes := v_notes - v_pid;
            END LOOP;
        END IF;
    ELSIF p_action = 'set' THEN
        v_trimmed_note := btrim(COALESCE(p_note, ''));
        IF p_position_ids IS NOT NULL THEN
            FOREACH v_pid IN ARRAY p_position_ids LOOP
                IF v_trimmed_note = '' THEN
                    v_notes := v_notes - v_pid;
                ELSE
                    v_notes := jsonb_set(v_notes, ARRAY[v_pid], to_jsonb(v_trimmed_note), true);
                END IF;
            END LOOP;
        END IF;
    ELSE
        RAISE EXCEPTION 'Invalid action: %', p_action;
    END IF;

    v_modules := jsonb_set(v_modules, ARRAY['position_notes'], v_notes, true);

    UPDATE public.systems
    SET modules = v_modules
    WHERE id = v_system_id;

    RETURN v_notes;
END;
$$;

REVOKE ALL ON FUNCTION public.update_position_notes(text, text[], text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_position_notes(text, text[], text, text) TO authenticated;
