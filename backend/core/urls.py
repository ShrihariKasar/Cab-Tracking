from django.http import HttpResponse, JsonResponse
from django.urls import path, re_path
from . import views_auth, views_complaints, views_compliance, views_customer, views_dispatch, views_drivers, views_fixed_routes, views_monitor, views_notifications, views_places, views_rides, views_schedules, views_sos
from .auth import require_admin, require_auth
from .db import fetch_one
from .infra import backup_database, get_metrics_snapshot


def favicon_view(_request):
    svg = (
        "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'>"
        "<rect width='64' height='64' rx='14' fill='#0f172a'/>"
        "<text x='50%' y='56%' dominant-baseline='middle' text-anchor='middle' "
        "font-family='system-ui,sans-serif' font-weight='900' font-size='28' fill='#10b981'>FP</text></svg>"
    )
    return HttpResponse(svg, content_type="image/svg+xml")


def health_check(_request):
    try:
        fetch_one("SELECT 1 AS ok")
        return JsonResponse({"ok": True, "db": "connected"})
    except Exception as exc:
        return JsonResponse({"ok": False, "db": "error", "message": str(exc)}, status=500)


@require_auth
@require_admin
def health_metrics(_request):
    return JsonResponse({"success": True, "data": get_metrics_snapshot()})


@require_auth
@require_admin
def trigger_backup(request):
    if request.method != "POST":
        return JsonResponse({"success": False, "message": "Method not allowed"}, status=405)
    path_out = backup_database()
    return JsonResponse({"success": True, "data": {"backupPath": path_out}})


urlpatterns = [
    path("", views_monitor.monitor_portal),
    path("driver", views_monitor.monitor_portal),
    path("driver/", views_monitor.monitor_portal),
    path("favicon.ico", favicon_view),
    path("waqt-logo.png", views_monitor.waqt_logo),
    path("monitor/waqt-logo.png", views_monitor.waqt_logo),
    path("sw.js", views_monitor.service_worker),
    path("manifest.webmanifest", views_monitor.web_manifest),
    path("vr-voice-bridge", views_monitor.vr_voice_bridge),
    path("monitor", views_monitor.monitor_portal),
    path("monitor/", views_monitor.monitor_portal),
    path("user", views_monitor.monitor_portal),
    path("user/", views_monitor.monitor_portal),
    path("customer", views_monitor.monitor_portal),
    path("customer/", views_monitor.monitor_portal),
    re_path(r"^sos/.*$", views_monitor.monitor_portal),
    path("monitor/assets/<path:asset_path>", views_monitor.monitor_asset),
    path("api/health", health_check),
    path("api/app/version", views_monitor.app_version),
    path("api/auth/login", views_auth.login),
    path("api/auth/register", views_auth.register),
    path("api/compliance/parental-consent/verify", views_compliance.verify_parental_consent),
    path("api/compliance/consent/withdraw", views_compliance.withdraw_consent),
    path("api/compliance/privacy-preferences", views_compliance.privacy_preferences),
    path("api/compliance/unsubscribe", views_compliance.unsubscribe_endpoint),
    path("api/compliance/marketing/send", views_compliance.send_marketing_email_endpoint),
    path("api/compliance/marketing/suppression", views_compliance.check_suppression_status),
    path("api/compliance/my-data", views_compliance.export_my_data),
    path("api/compliance/account", views_compliance.delete_my_account),
    path("api/drivers", views_drivers.drivers_collection),
    path("api/admin/drivers/<str:driver_id>/status", views_drivers.admin_update_driver_status),
    path("api/admin/drivers/<str:driver_id>/seats", views_drivers.admin_update_driver_seats),
    path("api/admin/drivers/<str:driver_id>/kyc", views_drivers.admin_verify_driver_kyc),
    path("api/admin/vehicles", views_drivers.admin_assign_vehicle),
    path("api/admin/vehicles/<str:vehicle_id>/assign", views_drivers.admin_reassign_vehicle),
    path("api/admin/overview", views_customer.get_admin_overview),
    path("api/admin/users/<str:customer_id>", views_customer.admin_user_detail),
    path("api/admin/fixed-routes", views_fixed_routes.fixed_routes_collection),
    path("api/admin/fixed-routes/<str:route_id>", views_fixed_routes.fixed_route_detail),
    path("api/admin/fixed-routes/<str:route_id>/members", views_fixed_routes.fixed_route_members),
    path("api/admin/fixed-routes/members/<str:member_id>", views_fixed_routes.remove_fixed_route_member),
    path("api/driver/fixed-routes", views_fixed_routes.driver_fixed_routes),
    path("api/drivers/<str:driver_id>", views_drivers.driver_detail),
    path("api/drivers/<str:driver_id>/kyc-upload", views_drivers.driver_kyc_upload),
    path("api/kyc-files/<str:driver_id>/<str:filename>", views_drivers.serve_kyc_file),
    path("api/drivers/<str:driver_id>/location", views_drivers.driver_location_endpoint),
    path("api/rides/start", views_rides.start_ride),
    path("api/rides/end", views_rides.end_ride),
    path("api/rides/history", views_rides.get_ride_history),
    path("api/rides/active", views_rides.get_active_rides),
    path("api/scheduled-rides", views_schedules.scheduled_rides_collection),
    path("api/scheduled-rides/<str:schedule_id>", views_schedules.scheduled_ride_detail),
    path("api/time-slots", views_schedules.time_slots_collection),
    path("api/time-slots/<str:slot_id>", views_schedules.time_slot_detail),
    path("api/rides/active/stops", views_customer.update_active_ride_stops),
    path("api/rides/active/bookings", views_customer.get_active_ride_bookings),
    path("api/rides/bookings/<str:booking_id>/verify-otp", views_customer.verify_booking_otp),
    path("api/rides/seat-switch/<str:request_id>", views_customer.resolve_seat_switch),
    path("api/rides/<str:ride_id>/route", views_rides.get_ride_route),
    path("api/places/search", views_places.search_places_endpoint),
    path("api/places/route", views_places.compute_route_endpoint),
    path("api/places/ola-style.json", views_places.ola_style_endpoint),
    path("api/places/ola-proxy/<path:subpath>", views_places.ola_proxy_endpoint),
    path("api/customers/me", views_customer.customer_me),
    path("api/customer/rides/match", views_customer.search_matching_rides),
    path("api/customer/bookings", views_customer.customer_bookings),
    path("api/customer/bookings/<str:booking_id>", views_customer.update_booking_status_or_delay),
    path("api/customer/bookings/<str:booking_id>/switch-seat", views_customer.request_seat_switch),
    path("api/customer/reschedule-requests", views_customer.customer_reschedule_requests),
    path("api/reschedule-requests/<str:req_id>", views_customer.resolve_reschedule_request),
    path("api/customer/sos", views_customer.trigger_sos),
    path("api/sos/<str:token>/verify", views_sos.verify_sos_viewer),
    path("api/sos/<str:token>/live", views_sos.sos_live_tracking),
    path("api/complaints", views_complaints.complaints_collection),
    path("api/admin/complaints/<str:complaint_id>", views_complaints.resolve_complaint),
    path("api/dispatch/requests", views_dispatch.dispatch_requests),
    path("api/dispatch/requests/<str:req_id>/assign", views_dispatch.assign_car_to_request),
    path("api/dispatch/requests/<str:req_id>/status", views_dispatch.update_dispatch_status),
    path("api/dispatch/assign-club", views_dispatch.assign_club_to_car),
    path("api/dispatch/reassign-driver", views_dispatch.reassign_driver_ride),
    path("api/dispatch/vr-call", views_dispatch.initiate_vr_call),
    path("api/notifications", views_notifications.notifications_list),
    path("api/notifications/read", views_notifications.notifications_mark_read),
    path("api/health", health_check),
    path("api/health/metrics", health_metrics),
    path("api/health/backup", trigger_backup),
]
