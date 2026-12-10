import asyncio
import json
import os
import subprocess
import decky

DEFAULT_MAX_ATTEMPTS = 5
DEFAULT_AUTO_ON_BOOT_WAKE = True


class Plugin:
    api_version = 0
    status_text = "Idle"
    is_running = False
    max_attempts = DEFAULT_MAX_ATTEMPTS
    auto_on_boot_wake = DEFAULT_AUTO_ON_BOOT_WAKE
    _sleep_watcher_proc = None
    _sleep_watcher_task = None

    @staticmethod
    def _get_settings_path():
        settings_dir = getattr(
            decky,
            "DECKY_PLUGIN_SETTINGS_DIR",
            os.path.expanduser("~/homebrew/settings/AutoWiFi5G"),
        )
        os.makedirs(settings_dir, exist_ok=True)
        return os.path.join(settings_dir, "settings.json")

    @staticmethod
    def _load_settings():
        path = Plugin._get_settings_path()
        if os.path.exists(path):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    val = int(data.get("max_attempts", DEFAULT_MAX_ATTEMPTS))
                    Plugin.max_attempts = max(1, min(100, val))
                    Plugin.auto_on_boot_wake = bool(
                        data.get("auto_on_boot_wake", DEFAULT_AUTO_ON_BOOT_WAKE)
                    )
            except Exception as e:
                decky.logger.error(f"AutoWiFi5G: Failed to load settings: {e}")

    @staticmethod
    def _save_settings():
        path = Plugin._get_settings_path()
        try:
            with open(path, "w", encoding="utf-8") as f:
                json.dump(
                    {
                        "max_attempts": Plugin.max_attempts,
                        "auto_on_boot_wake": Plugin.auto_on_boot_wake,
                    },
                    f,
                    indent=2,
                )
        except Exception as e:
            decky.logger.error(f"AutoWiFi5G: Failed to save settings: {e}")

    @staticmethod
    async def _watch_sleep_wake():
        try:
            proc = await asyncio.create_subprocess_exec(
                "gdbus",
                "monitor",
                "--system",
                "--dest",
                "org.freedesktop.login1",
                "--object-path",
                "/org/freedesktop/login1",
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL,
            )
            Plugin._sleep_watcher_proc = proc

            if not proc.stdout:
                return

            while True:
                line_bytes = await proc.stdout.readline()
                if not line_bytes:
                    break
                line = line_bytes.decode("utf-8", errors="ignore")
                if "PrepareForSleep" not in line:
                    continue

                if "false" in line.lower():
                    decky.logger.info("AutoWiFi5G: Wake detected via PrepareForSleep.")
                    if Plugin.auto_on_boot_wake:
                        await asyncio.sleep(2)
                        if not Plugin.is_running:
                            asyncio.create_task(Plugin.connect_5g_loop())
        except asyncio.CancelledError:
            pass
        except FileNotFoundError:
            decky.logger.warning("AutoWiFi5G: gdbus not found; wake listener inactive.")
        except Exception as e:
            decky.logger.error(f"AutoWiFi5G: Wake watcher error: {e}")
        finally:
            if Plugin._sleep_watcher_proc and Plugin._sleep_watcher_proc.returncode is None:
                try:
                    Plugin._sleep_watcher_proc.terminate()
                except Exception:
                    pass
            Plugin._sleep_watcher_proc = None

    async def _main(self):
        Plugin._load_settings()
        decky.logger.info(
            f"AutoWiFi5G: Backend started (api_version={Plugin.api_version}, "
            f"max_attempts={Plugin.max_attempts}, auto_on_boot_wake={Plugin.auto_on_boot_wake})"
        )
        if Plugin._sleep_watcher_task is None or Plugin._sleep_watcher_task.done():
            Plugin._sleep_watcher_task = asyncio.create_task(Plugin._watch_sleep_wake())

        if Plugin.auto_on_boot_wake:
            asyncio.create_task(Plugin.connect_5g_loop())
        else:
            Plugin.status_text = "Idle (auto disabled)"

    async def _unload(self):
        Plugin._save_settings()
        if Plugin._sleep_watcher_task and not Plugin._sleep_watcher_task.done():
            Plugin._sleep_watcher_task.cancel()
            try:
                await Plugin._sleep_watcher_task
            except asyncio.CancelledError:
                pass
        Plugin._sleep_watcher_task = None

    @staticmethod
    def _run(args):
        try:
            proc = subprocess.run(args, capture_output=True, text=True, timeout=15)
            return proc.returncode, proc.stdout.strip(), proc.stderr.strip()
        except Exception as e:
            return 1, "", str(e)

    @staticmethod
    def _get_saved_5g_connections():
        rc, out, _ = Plugin._run(["nmcli", "-t", "-f", "NAME,TYPE", "connection", "show"])
        if rc != 0:
            return []
        matches = []
        for line in out.splitlines():
            parts = line.rsplit(":", 1)
            if len(parts) == 2 and parts[1].strip() == "802-11-wireless":
                name = parts[0].strip()
                if name.endswith("_5G") and name not in matches:
                    matches.append(name)
        return matches

    @staticmethod
    def _get_actually_connected_ssid():
        rc, out, _ = Plugin._run(["nmcli", "-t", "-f", "IN-USE,SSID", "dev", "wifi"])
        if rc != 0:
            return None
        for line in out.splitlines():
            if ":" not in line:
                continue
            in_use, ssid = line.split(":", 1)
            if in_use.strip() == "*" and ssid.strip():
                return ssid.strip()
        return None

    async def get_state(self):
        return {
            "status": Plugin.status_text,
            "running": Plugin.is_running,
            "max_attempts": Plugin.max_attempts,
            "auto_on_boot_wake": Plugin.auto_on_boot_wake,
        }

    async def change_max_attempts(self, delta: int = 0, max_attempts: int | None = None):
        if max_attempts is not None:
            Plugin.max_attempts = max(1, min(100, int(max_attempts)))
        else:
            Plugin.max_attempts = max(1, min(100, Plugin.max_attempts + int(delta)))
        Plugin._save_settings()
        decky.logger.info(f"AutoWiFi5G: max_attempts={Plugin.max_attempts}")
        return Plugin.max_attempts

    async def set_auto_on_boot_wake(self, enabled: bool):
        Plugin.auto_on_boot_wake = bool(enabled)
        Plugin._save_settings()
        if not Plugin.auto_on_boot_wake:
            if not Plugin.is_running:
                Plugin.status_text = "Idle (auto disabled)"
        else:
            if not Plugin.is_running:
                saved_5g = await asyncio.to_thread(Plugin._get_saved_5g_connections)
                connected_ssid = await asyncio.to_thread(Plugin._get_actually_connected_ssid)
                if connected_ssid and connected_ssid in saved_5g:
                    Plugin.status_text = f"Connected: {connected_ssid}"
                else:
                    Plugin.status_text = "Idle"
        decky.logger.info(f"AutoWiFi5G: auto_on_boot_wake={Plugin.auto_on_boot_wake}")
        return Plugin.auto_on_boot_wake

    async def trigger_reconnect(self):
        if not Plugin.is_running:
            asyncio.create_task(Plugin.connect_5g_loop())
        return True

    @staticmethod
    async def connect_5g_loop():
        if Plugin.is_running:
            return
        Plugin.is_running = True
        delay_seconds = 3

        try:
            saved_5g = await asyncio.to_thread(Plugin._get_saved_5g_connections)
            if not saved_5g:
                Plugin.status_text = "No saved _5G profile found"
                return

            for attempt in range(1, Plugin.max_attempts + 1):
                connected_ssid = await asyncio.to_thread(Plugin._get_actually_connected_ssid)
                if connected_ssid and connected_ssid in saved_5g:
                    Plugin.status_text = f"Connected: {connected_ssid}"
                    return

                target_conn = saved_5g[0]
                Plugin.status_text = f"Attempt {attempt}/{Plugin.max_attempts}: {target_conn}..."

                await asyncio.to_thread(
                    Plugin._run, ["nmcli", "connection", "up", target_conn]
                )
                await asyncio.sleep(delay_seconds)

                connected_ssid = await asyncio.to_thread(Plugin._get_actually_connected_ssid)
                if connected_ssid and connected_ssid in saved_5g:
                    Plugin.status_text = f"Connected: {connected_ssid}"
                    return

            Plugin.status_text = f"Not connected to _5G (attempts: {Plugin.max_attempts})"
        finally:
            Plugin.is_running = False

