import { createApp } from "vue";
import { createPinia } from "pinia";
import Vant from "vant";
import "vant/lib/index.css";
import "./styles/global.css";
import App from "./App.vue";
import router from "./router";
import { initNativeUi } from "./services/native";

const app = createApp(App);

app.use(createPinia());
app.use(router);
app.use(Vant);

app.mount("#app");

// 初始化原生界面（状态栏样式等）
initNativeUi();
