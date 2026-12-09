(() => {
  const { createElement: e, useState, useEffect } = window.SP_REACT || {};
  const DFL = window.DFL || window.DECKY_UI || {};
  const definePlugin = DFL.definePlugin || ((fn) => fn);
  const PanelSection = DFL.PanelSection || ((props) => e("div", null, props.children));
  const PanelSectionRow = DFL.PanelSectionRow || ((props) => e("div", null, props.children));
  const ButtonItem = DFL.ButtonItem || ((props) =>
    e("button", {
      disabled: props.disabled,
      onClick: props.onClick,
      style: { padding: "8px 12px", marginTop: "6px", width: "100%" }
    }, props.children)
  );
  const staticClasses = DFL.staticClasses || { Title: "" };

  const Content = ({ serverAPI }) => {
    const [status, setStatus] = useState("Checking...");
    const [running, setRunning] = useState(false);
    const [maxAttempts, setMaxAttempts] = useState(15);

    const callMethod = async (name, args = {}) => {
      if (serverAPI && typeof serverAPI.callPluginMethod === "function") {
        return await serverAPI.callPluginMethod(name, args);
      }
      if (serverAPI && typeof serverAPI.callServerMethod === "function") {
        const res = await serverAPI.callServerMethod(name, args);
        return { success: true, result: res };
      }
      return { success: false };
    };

    const fetchState = async () => {
      try {
        const res = await callMethod("get_state", {});
        if (res && res.success && res.result) {
          setStatus(res.result.status);
          setRunning(Boolean(res.result.running));
          if (typeof res.result.max_attempts === "number") {
            setMaxAttempts(res.result.max_attempts);
          }
        }
      } catch (_) {}
    };

    useEffect(() => {
      fetchState();
      const interval = setInterval(fetchState, 2000);
      return () => clearInterval(interval);
    }, []);

    const handleAdjustAttempts = async (delta) => {
      const nextVal = Math.max(1, Math.min(100, maxAttempts + delta));
      setMaxAttempts(nextVal);
      try {
        const res = await callMethod("change_max_attempts", { delta });
        if (res && res.success && typeof res.result === "number") {
          setMaxAttempts(res.result);
        }
      } catch (_) {}
    };

    const handleRetry = async () => {
      setStatus("Starting...");
      try {
        await callMethod("trigger_reconnect", {});
        await fetchState();
      } catch (_) {}
    };

    const btnStyle = {
      minWidth: "42px",
      height: "32px",
      padding: "0 12px",
      borderRadius: "4px",
      border: "1px solid rgba(255, 255, 255, 0.25)",
      background: "rgba(255, 255, 255, 0.12)",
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
        e("div", { style: { padding: "6px 0", fontSize: "14px" } }, status)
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
                style: btnStyle,
                disabled: maxAttempts <= 1,
                onClick: () => handleAdjustAttempts(-1)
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
                style: btnStyle,
                disabled: maxAttempts >= 100,
                onClick: () => handleAdjustAttempts(1)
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
          ButtonItem,
          {
            layout: "below",
            disabled: running,
            onClick: handleRetry
          },
          running ? "Connecting..." : "Reconnect now"
        )
      )
    );
  };

  const pluginFactory = definePlugin((serverApi) => {
    return {
      title: e("div", { className: staticClasses.Title || "" }, "Auto Wi-Fi 5G"),
      content: e(Content, { serverAPI: serverApi }),
      icon: e("span", { style: { fontWeight: "bold", fontSize: "12px" } }, "5G"),
      onDismount() {}
    };
  });

  window.DECKY_PLUGIN = pluginFactory;
})();

