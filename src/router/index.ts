import { createRouter, createWebHistory } from "vue-router";
import { useSessionStore } from "@/stores/session";

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: "/login",
      name: "login",
      component: () => import("@/views/LoginView.vue"),
      meta: { public: true, title: "登录" },
    },
    {
      path: "/",
      component: () => import("@/layouts/MainLayout.vue"),
      children: [
        { path: "", redirect: "/home" },
        {
          path: "home",
          name: "home",
          component: () => import("@/views/HomeView.vue"),
          meta: { title: "首页" },
        },
        {
          path: "control",
          name: "control",
          component: () => import("@/views/ControlView.vue"),
          meta: { title: "车控" },
        },
        {
          path: "location",
          name: "location",
          component: () => import("@/views/LocationView.vue"),
          meta: { title: "定位" },
        },
        {
          path: "walk-navigation",
          name: "walkNavigation",
          component: () => import("@/views/WalkNavigationView.vue"),
          meta: { title: "步行导航", hideTabbar: true, back: "/location" },
        },
        {
          path: "messages",
          name: "messages",
          component: () => import("@/views/MessagesView.vue"),
          meta: { title: "消息" },
        },
        {
          path: "trips",
          name: "trips",
          component: () => import("@/views/TripsView.vue"),
          meta: { title: "行驶记录", hideTabbar: true },
        },
        {
          path: "maintenance",
          name: "maintenance",
          component: () => import("@/views/MaintenanceView.vue"),
          meta: { title: "汽车保养", hideTabbar: true },
        },
        {
          path: "settings",
          name: "settings",
          component: () => import("@/views/SettingsView.vue"),
          meta: { title: "我的" },
        },
      ],
    },
    { path: "/:pathMatch(.*)*", redirect: "/home" },
  ],
});

router.beforeEach(async (to) => {
  const session = useSessionStore();
  if (!session.restored) {
    await session.restore();
  }
  if (to.meta.public) {
    if (session.loggedIn) return "/home";
    return true;
  }
  if (!session.loggedIn) {
    return { name: "login" };
  }
  return true;
});

export default router;
