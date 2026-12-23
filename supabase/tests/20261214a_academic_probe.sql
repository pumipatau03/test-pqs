-- ตรวจ Role Academic (SYS-011 ระบบข้อมูลเกษตรกร · 14 ธ.ค. 69) — อ่านอย่างเดียว
-- ใช้: แทน :uid ด้วย id ผู้ใช้ แล้วรันทั้งก้อน (สวมสิทธิ์ authenticated ของคนนั้นชั่วคราวในรายการเดียว แล้ว rollback)
begin;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'uid', 'role', 'authenticated')::text, true);
select json_build_object(
  'role',            sys011.my_role(),
  'is_academic',     sys011.is_academic(),
  'is_audit_sc',     sys011.is_audit_sc(),
  -- มันลาน / ใบชั่ง (Academic ต้องได้ 0)
  'yards_sc',        (select count(*) from sys011.yards_sc),
  'weight_slips_sc', (select count(*) from sys011.weight_slips_sc),
  'yard_map_sc',     (select count(*) from sys011.cassava_yard_map_sc),
  'seller_map_sc',   (select count(*) from sys011.cassava_seller_map_sc),
  'yards',           (select count(*) from sys011.yards),
  'weight_slips',    (select count(*) from sys011.weight_slips),
  'yard_price',      (select count(*) from sys011.yard_price_survey),
  'breakdown',       (select count(*) from sys011.get_cassava_breakdown(2026, null, null)),
  'summary',         (select count(*) from sys011.get_cassava_weighing_summary(2026, null)),
  'monthly',         (select count(*) from sys011.get_cassava_weighing_monthly(2026)),
  'rankings',        (select count(*) from sys011.get_cassava_rankings(2026)),
  'lan_monthly2',    (select count(*) from sys011.get_cassava_lan_monthly2(2026, null)),
  'slips_page',      (select count(*) from sys011.get_cassava_slips_page(null::text, null::text, 2026, 11, null::text, null::text, true, 0, 50, null::int)),
  'origin',          (select count(*) from sys011.get_cassava_origin(2026, 11, null::text, null::text)),
  'yard_badge',      (select count(*) from sys011.get_yard_badge_stats()),
  'yard_delivery',   (select count(*) from sys011.get_yard_delivery_stats()),
  'd365_sync',       (select count(*) from sys011.get_d365_sync_status()),
  -- มันไร่ (Academic ต้องยังได้ เหมือน Audit (SC))
  'farmers_sc',      (select count(*) from sys011.farmers_sc),
  'plots_sc',        (select count(*) from sys011.plots_sc),
  'activities_sc',   (select count(*) from sys011.activities_sc),
  'cycles',          (select count(*) from sys011.cycles),
  'global_plots',    (sys011.get_global_stats() ->> 'plots'),
  'kpi_blocked',     (sys011.kpi_access_status() ->> 'blocked')
) as probe;
rollback;
