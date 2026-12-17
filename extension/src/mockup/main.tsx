import React from "react";
import ReactDOM from "react-dom/client";
import { Mockup } from "./Mockup";
import { initI18n, setLanguagePref } from "@shared/i18n";
import "../content/styles/content.css";

// The preview is used for README/landing screenshots; ?lang=en|ru selects UI language.
const langParam = new URLSearchParams(window.location.search).get("lang");
initI18n();
void setLanguagePref(langParam === "en" ? "en" : "ru");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Mockup />
  </React.StrictMode>
);
