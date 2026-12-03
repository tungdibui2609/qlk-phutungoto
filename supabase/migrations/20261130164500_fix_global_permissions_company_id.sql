-- Fix global system permissions accidentally tied to a non-existent legacy company_id
-- Because public.permissions has UNIQUE(code) and RLS "Strict Tenant Boundary" allows
-- all companies to read rows where company_id IS NULL, global permissions must have company_id = NULL.
UPDATE public.permissions
SET company_id = NULL
WHERE company_id = 'a0000000-0000-0000-0000-000000000001';
