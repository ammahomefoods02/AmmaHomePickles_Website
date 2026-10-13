
const SITE_ORIGIN = "https://www.ammahomepickles.in/";

self.addEventListener("push", event => {
  let data = {
    title: "Amma Home Foods",
    body: "You have a new update.",
    url: SITE_ORIGIN
  };

  try {
    if (event.data) {
      data = { ...data, ...event.data.json() };
    }
  } catch {
    // Keep the default notification if the payload is invalid.
  }

  let target = SITE_ORIGIN;
  try {
    const candidate = new URL(data.url, SITE_ORIGIN);
    if (candidate.origin === new URL(SITE_ORIGIN).origin) {
      target = candidate.href;
    }
  } catch {
    // Keep the trusted default URL.
  }

  const options = {
    body: String(data.body || "You have a new update."),
    icon: "/logo.jpg",
    badge: "/logo.jpg",
    data: { url: target }
  };

  if (
    typeof data.image === "string" &&
    data.image.startsWith("https://") &&
    data.image.length <= 2048
  ) {
    options.image = data.image;
  }

  event.waitUntil(
    self.registration.showNotification(
      String(data.title || "Amma Home Foods"),
      options
    )
  );
});

self.addEventListener("notificationclick", event => {
  event.notification.close();

  let target = SITE_ORIGIN;
  try {
    const candidate = new URL(
      event.notification.data?.url || SITE_ORIGIN,
      SITE_ORIGIN
    );

    if (candidate.origin === new URL(SITE_ORIGIN).origin) {
      target = candidate.href;
    }
  } catch {
    // Keep the trusted default URL.
  }

  event.waitUntil(clients.openWindow(target));
});
