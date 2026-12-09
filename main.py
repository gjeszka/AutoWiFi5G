import asyncio
import json
import os
import subprocess
import decky

class Plugin:
    status_text = "Idle"
    is_running = False
    max_attempts = 15

    def _get_settings_path(self):
        settings_dir = getattr(decky, "DECKY_PLUGIN_SETTINGS_DIR", os.path.expanduser("~/homebrew/settings/AutoWiFi5G"))
        os.makedirs(settings_dir, exist_ok=True)
        return os.path.join(settings_dir, "settings.json")

    def _load_settings(self):
        path = self._get_settings_path()
        if os.path.exists(path):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    val = int(data.get("max_attempts", 15))
                    self.max_attempts = max(1, min(100, val))
            except Exception as e:
                decky.logger.error(f"AutoWiFi5G: Failed to load settings: {e}")

    def _save_settings(self):
        path = self._get_settings_path()
        try:
            with open(path, "w", encoding="utf-8") as f:
                json.dump({"max_attempts": self.max_attempts}, f, indent=2)
        except Exception as e:
            decky.logger.error(f"AutoWiFi5G: Failed to save settings: {e}")

    async def _main(self):
        self._load_settings()
        decky.logger.info(f"AutoWiFi5G: Backend started (max_attempts={self.max_attempts}).")
        asyncio.create_task(self.connect_5g_loop())

    async def get_state(self):
        return {
            "status": self.status_text,
            "running": self.is_running,
            "max_attempts": self.max_attempts
        }

    async def change_max_attempts(self, delta: int):
        self.max_attempts = max(1, min(100, self.max_attempts + int(delta)))
        self._save_settings()
        decky.logger.info(f"AutoWiFi5G: max_attempts updated to {self.max_attempts}")
        return self.max_attempts

    async def trigger_reconnect(self):
        if not self.is_running:
            asyncio.create_task(self.connect_5g_loop())
        return True

    async def connect_5g_loop(self):
        if self.is_running:
            return
        self.is_running = True
        delay_seconds = 3

        try:
            attempt = 0
            while attempt < self.max_attempts:
                attempt += 1

                # Check active Wi-Fi connection
                active_wifi = self.run_cmd("nmcli -t -f ACTIVE,SSID dev wifi | grep '^yes:'")
                if "_5G" in active_wifi:
                    ssid = active_wifi.split(":", 1)[1] if ":" in active_wifi else active_wifi
                    self.status_text = f"Connected: {ssid}"
                    decky.logger.info(f"AutoWiFi5G: {self.status_text}")
                    return

                # Find saved Wi-Fi connection ending with _5G
                saved_conns = self.run_cmd("nmcli -t -f NAME,TYPE connection show | grep ':802-11-wireless'")
                target_ssid = None
                for line in saved_conns.splitlines():
                    name = line.split(":")[0]
                    if name.endswith("_5G"):
                        target_ssid = name
                        break

                if not target_ssid:
                    self.status_text = "No saved _5G network found"
                    decky.logger.warning("AutoWiFi5G: No saved _5G profile found.")
                    return

                self.status_text = f"Attempt {attempt}/{self.max_attempts}: {target_ssid}..."
                decky.logger.info(f"AutoWiFi5G: {self.status_text}")

                self.run_cmd(f"nmcli connection up '{target_ssid}'")
                await asyncio.sleep(delay_seconds)

            self.status_text = f"Failed after {self.max_attempts} attempts"
            decky.logger.error("AutoWiFi5G: Max attempts reached.")
        finally:
            self.is_running = False

    def run_cmd(self, cmd):
        result = subprocess.run(cmd, shell=True, capture_output=True, text=True)
        return result.stdout.strip()
