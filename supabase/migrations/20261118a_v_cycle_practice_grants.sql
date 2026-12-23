-- ============================================================================
-- Security Advisor (18 พ.ย. 2569) — ทาง ก ที่คุณเบนส์อนุมัติ
-- v_cycle_practice (หน้าวิเคราะห์ผลผลิต) ได้สิทธิ์เต็มจาก default privileges:
--   anon / authenticated = arwdDxtm (insert/update/delete/truncate/references/trigger)
-- หน้าเว็บใช้แค่ select (src/lib/queries.ts getPractice) → เหลือ select ให้ authenticated
-- anon ไม่ต้องใช้เลย
--
-- ก่อนแก้ (สำรองไว้):
--   {postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
-- ย้อนกลับ:
--   grant all on sys011.v_cycle_practice to anon, authenticated;
-- ============================================================================

revoke all on sys011.v_cycle_practice from anon;
revoke all on sys011.v_cycle_practice from authenticated;
grant select on sys011.v_cycle_practice to authenticated;
