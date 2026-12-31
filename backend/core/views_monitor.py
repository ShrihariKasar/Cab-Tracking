import mimetypes
import os
import re
from pathlib import Path
import requests as http_requests
from django.http import HttpResponse, HttpResponseNotFound, JsonResponse
from .infra import cache_get, cache_set

_ADMIN_DIST_DIR = Path(__file__).resolve().parents[2] / "admin" / "dist"
_PORTAL_DIST_DIR = Path(__file__).resolve().parents[1] / "portal_dist"
_GITHUB_RELEASES_URL = "https://api.github.com/repos/ShrihariKasar/Cab-Tracking/releases/latest"


def _resolve_dist_dir() -> Path:
    if (_ADMIN_DIST_DIR / "index.html").exists():
        return _ADMIN_DIST_DIR
    return _PORTAL_DIST_DIR


def monitor_portal(_request):
    idx = _resolve_dist_dir() / "index.html"
    if not idx.exists():
        return HttpResponseNotFound("Admin React build not found. Run npm run build in admin/.")
    return HttpResponse(idx.read_text(encoding="utf-8"), content_type="text/html")


def monitor_asset(_request, asset_path: str):
    dist_dir = _resolve_dist_dir()
    target = (dist_dir / "assets" / asset_path).resolve()
    assets_root = (dist_dir / "assets").resolve()
    if not str(target).startswith(str(assets_root)) or not target.is_file():
        return HttpResponseNotFound("Asset not found")
    ctype, _ = mimetypes.guess_type(str(target))
    return HttpResponse(target.read_bytes(), content_type=ctype or "application/octet-stream")


def waqt_logo(_request):
    dist_dir = _resolve_dist_dir()
    target = dist_dir / "waqt-logo.png"
    if not target.is_file():
        return HttpResponseNotFound("Logo not found")
    return HttpResponse(target.read_bytes(), content_type="image/png")


def app_version(_request):
    env_code = (os.getenv("APP_LATEST_VERSION_CODE") or "").strip()
    env_url = (os.getenv("APP_APK_URL") or "").strip()
    if env_code.isdigit() and env_url:
        return JsonResponse({
            "success": True,
            "data": {
                "versionCode": int(env_code),
                "versionName": (os.getenv("APP_LATEST_VERSION_NAME") or f"1.0.{max(0, int(env_code) - 10)}").strip(),
                "apkUrl": env_url,
                "notes": (os.getenv("APP_RELEASE_NOTES") or "").strip(),
            },
        })

    cache_key = "app_latest_release_v1"
    cached = cache_get(cache_key)
    if cached is not None:
        return JsonResponse({"success": True, "data": cached})

    data = {"versionCode": 0, "versionName": "", "apkUrl": "", "notes": ""}
    try:
        resp = http_requests.get(
            _GITHUB_RELEASES_URL,
            headers={"Accept": "application/vnd.github+json", "User-Agent": "FleetPulse-Backend"},
            timeout=4,
        )
        if resp.ok:
            rel = resp.json()
            tag = str(rel.get("tag_name") or "").strip()
            m = re.match(r"^v?(\d+)\.(\d+)\.(\d+)$", tag)
            if m:
                build_num = int(m.group(3))
                data["versionName"] = f"{m.group(1)}.{m.group(2)}.{build_num}"
                data["versionCode"] = 10 + build_num
            for asset in rel.get("assets") or []:
                name = str(asset.get("name") or "").lower()
                if name.endswith(".apk") and asset.get("browser_download_url"):
                    data["apkUrl"] = str(asset["browser_download_url"])
                    break
            data["notes"] = str(rel.get("body") or "")[:300]
    except Exception:
        pass

    cache_set(cache_key, data, 300)
    return JsonResponse({"success": True, "data": data})


def service_worker(_request):
    js = """self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification && event.notification.data && event.notification.data.url) || '/monitor';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          if (targetUrl && 'navigate' in client && !client.url.endsWith(targetUrl)) {
            client.navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
"""
    resp = HttpResponse(js, content_type="application/javascript")
    resp["Service-Worker-Allowed"] = "/"
    resp["Cache-Control"] = "no-cache"
    return resp


def web_manifest(_request):
    manifest = {
        "name": "FleetPulse Admin & Mobility",
        "short_name": "FleetPulse",
        "start_url": "/monitor",
        "display": "standalone",
        "theme_color": "#090D16",
        "background_color": "#090D16",
        "icons": [
            {"src": "/favicon.ico", "sizes": "64x64 192x192 512x512", "type": "image/svg+xml", "purpose": "any"}
        ],
    }
    resp = JsonResponse(manifest)
    resp["Content-Type"] = "application/manifest+json"
    return resp


def vr_voice_bridge(_request):
    html = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>FleetPulse VR Voice Engine</title>
</head>
<body style="margin:0;background:transparent;">
  <audio id="remoteAudio" autoplay playsinline></audio>
  <script>
    (function () {
      var pc = null;
      var localStream = null;
      var pendingIce = [];
      var activeCallId = null;
      var remoteAudio = document.getElementById('remoteAudio');

      function post(evt) {
        try {
          if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
            window.ReactNativeWebView.postMessage(JSON.stringify(evt));
          }
        } catch (e) {}
      }

      function cleanup(preserveCallId) {
        try {
          if (localStream) {
            localStream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
          }
        } catch (e) {}
        localStream = null;
        try {
          if (pc) {
            pc.onicecandidate = null;
            pc.ontrack = null;
            pc.onconnectionstatechange = null;
            pc.oniceconnectionstatechange = null;
            pc.close();
          }
        } catch (e) {}
        pc = null;
        if (preserveCallId) {
          pendingIce = pendingIce.filter(function (it) { return it && it.callId === preserveCallId; });
        } else {
          pendingIce = [];
        }
        activeCallId = preserveCallId || null;
        try {
          if (remoteAudio) {
            remoteAudio.srcObject = null;
          }
        } catch (e) {}
      }

      function ensureMic() {
        if (localStream) return Promise.resolve(localStream);
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          return Promise.reject(new Error('Audio calling is not supported on this device'));
        }
        return navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        }).then(function (stream) {
          localStream = stream;
          return stream;
        });
      }

      function flushPendingIce() {
        if (!pc || !pc.remoteDescription) return;
        var keep = [];
        for (var i = 0; i < pendingIce.length; i++) {
          var item = pendingIce[i];
          if (!item || !item.candidate) continue;
          if (item.callId && activeCallId && item.callId !== activeCallId) {
            keep.push(item);
            continue;
          }
          pc.addIceCandidate(new RTCIceCandidate(item.candidate)).catch(function () {});
        }
        pendingIce = keep;
      }

      function createPeer(callId, iceServers) {
        var peer = new RTCPeerConnection({
          iceServers: iceServers || [],
          iceCandidatePoolSize: 4
        });
        peer.onicecandidate = function (ev) {
          if (ev.candidate) {
            post({ type: 'ICE', callId: callId, candidate: ev.candidate });
          }
        };
        peer.ontrack = function (ev) {
          try {
            var stream = (ev.streams && ev.streams[0]) || (ev.track ? new MediaStream([ev.track]) : null);
            if (remoteAudio && stream) {
              remoteAudio.muted = false;
              remoteAudio.volume = 1.0;
              remoteAudio.srcObject = stream;
              var p = remoteAudio.play();
              if (p && p.catch) p.catch(function () {});
            }
          } catch (e) {}
        };
        peer.onconnectionstatechange = function () {
          post({ type: 'STATE', callId: callId, state: peer.connectionState });
        };
        peer.oniceconnectionstatechange = function () {
          post({ type: 'ICE_STATE', callId: callId, state: peer.iceConnectionState });
        };
        return peer;
      }

      window.__fpRtcCommand = function (cmd) {
        if (!cmd || !cmd.type) return;
        if (cmd.type === 'START_CALLER') {
          cleanup(cmd.callId);
          ensureMic().then(function (stream) {
            if (activeCallId !== cmd.callId) return;
            pc = createPeer(cmd.callId, cmd.iceServers);
            stream.getTracks().forEach(function (t) { pc.addTrack(t, stream); });
            return pc.createOffer({ offerToReceiveAudio: true }).then(function (offer) {
              return pc.setLocalDescription(offer).then(function () {
                post({ type: 'OFFER', callId: cmd.callId, sdp: offer });
              });
            });
          }).catch(function (err) {
            post({ type: 'ERROR', callId: cmd.callId, message: (err && err.message) || 'Microphone access denied' });
          });
          return;
        }
        if (cmd.type === 'START_CALLEE') {
          cleanup(cmd.callId);
          ensureMic().then(function (stream) {
            if (activeCallId !== cmd.callId) return;
            pc = createPeer(cmd.callId, cmd.iceServers);
            stream.getTracks().forEach(function (t) { pc.addTrack(t, stream); });
            return pc.setRemoteDescription(new RTCSessionDescription(cmd.offer)).then(function () {
              flushPendingIce();
              return pc.createAnswer();
            }).then(function (answer) {
              return pc.setLocalDescription(answer).then(function () {
                post({ type: 'ANSWER', callId: cmd.callId, sdp: answer });
              });
            });
          }).catch(function (err) {
            post({ type: 'ERROR', callId: cmd.callId, message: (err && err.message) || 'Microphone access denied' });
          });
          return;
        }
        if (cmd.type === 'REMOTE_ANSWER') {
          if (!pc || (cmd.callId && activeCallId && cmd.callId !== activeCallId)) return;
          pc.setRemoteDescription(new RTCSessionDescription(cmd.sdp)).then(function () {
            flushPendingIce();
          }).catch(function (err) {
            post({ type: 'ERROR', callId: activeCallId, message: (err && err.message) || 'Failed to finalize call audio' });
          });
          return;
        }
        if (cmd.type === 'REMOTE_ICE') {
          if (!cmd.candidate) return;
          if (!pc || !pc.remoteDescription) {
            pendingIce.push({ callId: cmd.callId || activeCallId, candidate: cmd.candidate });
            return;
          }
          pc.addIceCandidate(new RTCIceCandidate(cmd.candidate)).catch(function () {});
          return;
        }
        if (cmd.type === 'SET_MUTE') {
          var muted = !!cmd.muted;
          if (localStream) {
            localStream.getAudioTracks().forEach(function (t) { t.enabled = !muted; });
          }
          return;
        }
        if (cmd.type === 'HANGUP') {
          cleanup();
        }
      };

      post({ type: 'READY' });
    })();
  </script>
</body>
</html>
"""
    resp = HttpResponse(html, content_type="text/html; charset=utf-8")
    resp["Cache-Control"] = "no-cache"
    resp["Permissions-Policy"] = "microphone=(self)"
    return resp
