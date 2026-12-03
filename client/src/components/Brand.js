import React from "react";
import { useTheme } from "../context/ThemeContext";

export default function Brand({ compact = false }) {
  const { theme } = useTheme();
  return (
    <span className={compact ? "medtours-brand medtours-brand--compact" : "medtours-brand"}>
      <img src={theme === "dark" ? "/logo-medtour-white.png" : "/logo-medtour.png"}
        alt="Medtours, agence de voyages" width="566" height="168" />
    </span>
  );
}
