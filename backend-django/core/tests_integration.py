import json
from django.test import Client, SimpleTestCase
from core.infra import GEOCODE_CB, backup_database, cache_get, cache_set, get_metrics_snapshot, hash_password, verify_password


class FleetPulseProductionTests(SimpleTestCase):
    def test_argon2id_hashing_and_verification(self):
        hashed = hash_password("SecurePass@2026")
        self.assertTrue(hashed.startswith("$argon2id$"))
        self.assertTrue(verify_password("SecurePass@2026", hashed))
        self.assertFalse(verify_password("WrongPass", hashed))

    def test_cache_and_circuit_breaker(self):
        cache_set("test:key", {"ok": True}, ttl_seconds=10)
        self.assertEqual(cache_get("test:key"), {"ok": True})
        self.assertTrue(GEOCODE_CB.allow())
        state = GEOCODE_CB.state()
        self.assertEqual(state["name"], "geocoding")

    def test_health_and_rbac_master_admin_readonly(self):
        c = Client()
        res = c.get("/api/health")
        self.assertIn(res.status_code, (200, 500))
        self.assertIn("X-Trace-Id", res)
        self.assertIn("X-Response-Time-Ms", res)

        # Unauthenticated metrics blocked
        m_res = c.get("/api/health/metrics")
        self.assertEqual(m_res.status_code, 401)

        # Master Admin read-only enforcement via JWT
        from core.auth import sign_token

        master_tok = sign_token({"sub": "master-1", "role": "MASTER_ADMIN", "fullName": "Master"})
        headers = {"HTTP_AUTHORIZATION": f"Bearer {master_tok}"}

        get_res = c.get("/api/health/metrics", **headers)
        self.assertEqual(get_res.status_code, 200)
        data = json.loads(get_res.content)["data"]
        self.assertIn("p95Ms", data)
        self.assertIn("cacheBackend", data)

        # Master Admin cannot mutate
        post_res = c.post(
            "/api/dispatch/assign-club",
            data=json.dumps({"driverId": "d1", "requestIds": ["r1"]}),
            content_type="application/json",
            **headers,
        )
        self.assertEqual(post_res.status_code, 403)

    def test_metrics_and_backup_helper(self):
        snap = get_metrics_snapshot()
        self.assertIn("p95Ms", snap)
        self.assertIn("circuitBreakers", snap)
        backup_path = backup_database()
        if backup_path is not None:
            self.assertTrue(backup_path.endswith(".sqlite3"))
