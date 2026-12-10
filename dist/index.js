const { createElement: e, useState, useEffect, useRef } = window.SP_REACT || {};
const DFL = window.DFL || window.DECKY_UI || {};
const definePlugin = DFL.definePlugin || ((fn) => fn);
const PanelSection = DFL.PanelSection || ((props) => e("div", null, props.children));
const PanelSectionRow = DFL.PanelSectionRow || ((props) => e("div", null, props.children));
const ToggleField =
  DFL.ToggleField ||
  (({ label, description, checked, disabled, onChange }) =>
    e(
      "label",
      {
        style: {
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "8px 0",
          width: "100%",
          cursor: disabled ? "default" : "pointer",
          fontSize: "14px",
          opacity: disabled ? 0.6 : 1
        }
      },
      e("span", null, description ? `${label} — ${description}` : label),
      e("input", {
        type: "checkbox",
        checked: Boolean(checked),
        disabled: Boolean(disabled),
        onChange: (ev) => onChange && onChange(Boolean(ev.target.checked)),
        style: { width: "18px", height: "18px", cursor: disabled ? "default" : "pointer" }
      })
    ));
const staticClasses = DFL.staticClasses || { Title: "" };

const Content = ({ serverAPI }) => {
  const [status, setStatus] = useState("Checking...");
  const [running, setRunning] = useState(false);
  const [maxAttempts, setMaxAttempts] = useState(5);
  const [autoOnBootWake, setAutoOnBootWake] = useState(true);
  const [savingAuto, setSavingAuto] = useState(false);
  const toggleSeqRef = useRef(0);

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
    const seqAtStart = toggleSeqRef.current;
    try {
      const data = await callBackend("get_state", {});
      if (data && typeof data === "object") {
        if (typeof data.status === "string") setStatus(data.status);
        if ("running" in data) setRunning(Boolean(data.running));
        if (typeof data.max_attempts === "number") setMaxAttempts(data.max_attempts);
        if ("auto_on_boot_wake" in data && seqAtStart === toggleSeqRef.current) {
          setAutoOnBootWake(Boolean(data.auto_on_boot_wake));
        }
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

  const handleToggleAuto = async (nextChecked) => {
    const prevValue = autoOnBootWake;
    const seq = ++toggleSeqRef.current;
    setAutoOnBootWake(nextChecked);
    setSavingAuto(true);
    try {
      const res = await callBackend("set_auto_on_boot_wake", { enabled: nextChecked });
      if (seq === toggleSeqRef.current) {
        if (typeof res === "boolean") {
          setAutoOnBootWake(res);
        }
        await fetchState();
      }
    } catch (err) {
      if (seq === toggleSeqRef.current) {
        setAutoOnBootWake(prevValue);
        setStatus(`Err: ${err && err.message ? err.message : String(err)}`);
      }
    } finally {
      if (seq === toggleSeqRef.current) {
        setSavingAuto(false);
      }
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
      e(ToggleField, {
        label: "Auto connect on boot / wake",
        checked: autoOnBootWake,
        disabled: savingAuto,
        onChange: handleToggleAuto
      })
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
