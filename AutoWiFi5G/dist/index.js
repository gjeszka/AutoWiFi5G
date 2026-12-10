const { createElement: e, useState, useEffect } = window.SP_REACT || {};
const DFL = window.DFL || window.DECKY_UI || {};
const definePlugin = DFL.definePlugin || ((fn) => fn);
const PanelSection = DFL.PanelSection || ((props) => e("div", null, props.children));
const PanelSectionRow = DFL.PanelSectionRow || ((props) => e("div", null, props.children));
const staticClasses = DFL.staticClasses || { Title: "" };

const Content = ({ serverAPI }) => {
  const [status, setStatus] = useState("Checking...");
  const [running, setRunning] = useState(false);
  const [maxAttempts, setMaxAttempts] = useState(5);

  const callBackend = async (method, args = {}) => {
    if (!serverAPI || typeof serverAPI.callPluginMethod !== "function") {
      throw new Error("callPluginMethod unavailable");
    }
    const res = await serverAPI.callPluginMethod(method, args);
    if (res && typeof res === "object" && "success" in res) {
      if (!res.success) {
        throw new Error(String(res.result || `${method} failed`));
      }
      return res.result;
    }
    return res;
  };

  const fetchState = async () => {
    try {
      const data = await callBackend("get_state", {});
      if (data && typeof data === "object") {
        if (typeof data.status === "string") setStatus(data.status);
        if ("running" in data) setRunning(Boolean(data.running));
        if (typeof data.max_attempts === "number") setMaxAttempts(data.max_attempts);
      }
    } catch (err) {
      setStatus(`Err: ${err && err.message ? err.message : String(err)}`);
    }
  };

  useEffect(() => {
    fetchState();
    const timer = setInterval(fetchState, 2000);
    return () => clearInterval(timer);
  }, []);

  const handleAdjust = async (delta) => {
    const nextVal = Math.max(1, Math.min(100, maxAttempts + delta));
    setMaxAttempts(nextVal);
    try {
      const res = await callBackend("change_max_attempts", { delta, max_attempts: nextVal });
      if (typeof res === "number") {
        setMaxAttempts(res);
      }
      await fetchState();
    } catch (err) {
      setStatus(`Err: ${err && err.message ? err.message : String(err)}`);
    }
  };

  const handleReconnect = async () => {
    setStatus("Starting...");
    try {
      await callBackend("trigger_reconnect", {});
      await fetchState();
    } catch (err) {
      setStatus(`Err: ${err && err.message ? err.message : String(err)}`);
    }
  };

  const btnStyle = {
    minWidth: "44px",
    height: "34px",
    padding: "0 12px",
    borderRadius: "4px",
    border: "1px solid rgba(255, 255, 255, 0.3)",
    background: "rgba(255, 255, 255, 0.15)",
    color: "#ffffff",
    fontSize: "16px",
    fontWeight: "bold",
    cursor: "pointer"
  };

  return e(
    PanelSection,
    { title: "5GHz Connection" },
    e(
      PanelSectionRow,
      null,
      e("div", { style: { padding: "6px 0", fontSize: "14px", wordBreak: "break-word" } }, status)
    ),
    e(
      PanelSectionRow,
      null,
      e(
        "div",
        {
          style: {
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "8px 0",
            width: "100%"
          }
        },
        e("span", { style: { fontSize: "14px" } }, "Max attempts"),
        e(
          "div",
          { style: { display: "flex", alignItems: "center", gap: "10px" } },
          e(
            "button",
            {
              type: "button",
              style: btnStyle,
              disabled: maxAttempts <= 1,
              onClick: () => handleAdjust(-1)
            },
            "-"
          ),
          e(
            "span",
            { style: { minWidth: "24px", textAlign: "center", fontWeight: "bold", fontSize: "15px" } },
            String(maxAttempts)
          ),
          e(
            "button",
            {
              type: "button",
              style: btnStyle,
              disabled: maxAttempts >= 100,
              onClick: () => handleAdjust(1)
            },
            "+"
          )
        )
      )
    ),
    e(
      PanelSectionRow,
      null,
      e(
        "button",
        {
          type: "button",
          disabled: running,
          onClick: handleReconnect,
          style: {
            padding: "10px 14px",
            marginTop: "6px",
            width: "100%",
            borderRadius: "4px",
            border: "1px solid rgba(255, 255, 255, 0.3)",
            background: running ? "rgba(255, 255, 255, 0.06)" : "rgba(255, 255, 255, 0.18)",
            color: "#ffffff",
            fontSize: "14px",
            fontWeight: "bold",
            cursor: running ? "default" : "pointer"
          }
        },
        running ? "Connecting..." : "Reconnect now"
      )
    )
  );
};

window.plugin_export = definePlugin((serverApi) => {
  return {
    title: e("div", { className: staticClasses.Title || "" }, "Auto Wi-Fi 5G"),
    content: e(Content, { serverAPI: serverApi }),
    icon: e("span", { style: { fontWeight: "bold", fontSize: "12px" } }, "5G"),
    onDismount() {}
  };
});
