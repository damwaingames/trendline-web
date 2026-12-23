import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";
import { keepUpdated, update } from "./updates";

const target = document.getElementById("app");
if (!target) throw new Error("index.html has no #app");

// Nothing's been typed yet, so it's a good time to move to a new version.
if (!(await update().catch(() => false))) {
  mount(App, { target });
  keepUpdated();
}
