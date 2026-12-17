import React from "react";
import ReactDOM from "react-dom/client";
import { Popup } from "./Popup";
import "../content/styles/content.css";
import { initI18n } from "@shared/i18n";

initI18n();

const root = ReactDOM.createRoot(document.getElementById("root")!);
root.render(
  <React.StrictMode>
    <Popup />
  </React.StrictMode>
);
