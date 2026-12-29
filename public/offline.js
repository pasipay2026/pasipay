(() => {
  const storagePrefix = "pasipay:offline:v1:";
  const publicStoragePrefix = "pasipay:offline:public:v1:";
  let activeUserId = null;
  try {
    activeUserId = localStorage.getItem(`${storagePrefix}active-user`);
  } catch (error) {
    console.error("PasiPay could not access saved offline information.", error);
  }
  const content = document.getElementById("offline-content");
  const title = document.getElementById("offline-title");

  function readSnapshot(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const snapshot = JSON.parse(raw);
      if (!snapshot || typeof snapshot.savedAt !== "string" || !("value" in snapshot)) return null;
      return snapshot;
    } catch (error) {
      console.error("PasiPay could not read saved offline information.", error);
      return null;
    }
  }

  function element(tagName, text, className) {
    const node = document.createElement(tagName);
    if (text !== undefined) node.textContent = String(text);
    if (className) node.className = className;
    return node;
  }

  function addSavedTime(parent, savedAt) {
    const date = new Date(savedAt);
    const label = Number.isNaN(date.getTime()) ? "Saved on this device" : `Last saved ${date.toLocaleString("en-UG")}`;
    parent.append(element("p", label));
  }

  function addNotice(parent, text) {
    parent.append(element("p", text, "offline-note"));
  }

  function savedProfile(userId) {
    const snapshot = readSnapshot(`${storagePrefix}user:${encodeURIComponent(userId)}:profile`);
    const profile = snapshot && snapshot.value;
    if (!profile || typeof profile !== "object") return false;

    title.textContent = "Your saved profile";
    const section = element("section", undefined, "offline-record");
    section.append(element("h2", profile.name || "PasiPay account"));
    section.append(element("p", profile.email || "Email not available"));
    section.append(element("p", `Phone: ${profile.phone || "Not provided"}`));
    section.append(element("p", `${profile.roleLabel || "PasiPay"} account`));
    if (profile.organizerCode) section.append(element("p", `Organizer ID: ${profile.organizerCode}`));
    if (Number.isFinite(profile.ticketCount)) section.append(element("p", `Tickets on last sync: ${profile.ticketCount}`));
    addSavedTime(section, snapshot.savedAt);
    addNotice(section, "Profile editing and account security actions are unavailable offline.");
    content.append(section);
    return true;
  }

  function savedTickets(userId) {
    const snapshot = readSnapshot(`${storagePrefix}user:${encodeURIComponent(userId)}:tickets`);
    const data = snapshot && snapshot.value;
    if (!data || !Array.isArray(data.orders)) return false;

    title.textContent = "Your saved tickets";
    addSavedTime(content, snapshot.savedAt);
    addNotice(content, "Order and check-in status may have changed since this copy was saved. Ticket QR codes are read-only while offline.");
    if (data.orders.length === 0) {
      content.append(element("p", "There were no orders on your last sync."));
      return true;
    }

    const notices = new Map(
      (Array.isArray(data.notifications) ? data.notifications : [])
        .map((notice) => [notice.event_id, notice]),
    );
    data.orders.forEach((order) => {
      if (!order || typeof order.order_reference !== "string") return;
      const card = element("section", undefined, "offline-record");
      card.append(element("h2", order.event_name || "Event"));
      card.append(element("p", `Order: ${String(order.status || "unknown").replaceAll("_", " ")}`));
      card.append(element("p", `Event: ${formatDate(order.event_starts_at)} · ${order.venue || "Venue not available"}`));
      card.append(element("p", `${Number(order.ticket_count) || 0} tickets - ${order.order_reference}`));
      const notice = notices.get(order.event_id);
      if (notice) card.append(element("p", `Date changed: ${formatDate(notice.previous_starts_at)} to ${formatDate(notice.new_starts_at)}`));
      const link = element("a", order.status === "paid" ? "Open saved ticket" : "Open saved order");
      link.href = `/order/${encodeURIComponent(order.order_reference)}`;
      card.append(link);
      content.append(card);
    });
    return true;
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Date not available" : date.toLocaleString("en-UG", { timeZone: "Africa/Kampala" });
  }

  function addEventCard(parent, event) {
    if (!event || typeof event.id !== "string" || typeof event.name !== "string") return false;
    const card = element("article", undefined, "offline-event-card");
    card.append(element("h2", event.name));
    if (event.category) card.append(element("p", event.category, "offline-event-category"));
    card.append(element("p", formatDate(event.starts_at)));
    card.append(element("p", event.venue || "Venue not available"));
    if (event.description) card.append(element("p", event.description));

    const details = readSnapshot(`${publicStoragePrefix}event:${encodeURIComponent(event.id)}`);
    if (details) {
      const link = element("a", "Open saved event details");
      link.href = `/events/${encodeURIComponent(event.id)}`;
      card.append(link);
    } else {
      card.append(element("p", "Open this event online once to save its details for later."));
    }
    parent.append(card);
    return true;
  }

  function savedHome() {
    const home = readSnapshot(`${publicStoragePrefix}home`);
    const eventsSnapshot = readSnapshot(`${publicStoragePrefix}events:1`);
    const events = Array.isArray(eventsSnapshot?.value) ? eventsSnapshot.value : [];
    if (!home && !eventsSnapshot) return false;

    title.textContent = "PasiPay home";
    content.append(element("p", "You can still explore the public event information saved on this device."));
    addSavedTime(content, home?.savedAt || eventsSnapshot.savedAt);
    addNotice(content, "Event details may have changed. Booking and payments need an internet connection.");

    const featuredEvent = home?.value?.featuredEvent;
    if (featuredEvent) {
      content.append(element("h2", "Event spotlight"));
      addEventCard(content, featuredEvent);
    }

    const otherEvents = events.filter((event) => event?.id !== featuredEvent?.id);
    if (otherEvents.length > 0) {
      content.append(element("h2", "More saved events"));
      const list = element("div", undefined, "offline-event-list");
      otherEvents.forEach((event) => addEventCard(list, event));
      content.append(list);
    }
    if (!featuredEvent && events.length === 0) {
      content.append(element("p", "Browse events while online to save them for your next offline visit."));
    }
    return true;
  }

  function savedEvents() {
    const requestedPage = Number(new URLSearchParams(window.location.search).get("page") || 1);
    const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
    const snapshot = readSnapshot(`${publicStoragePrefix}events:${page}`)
      || (page !== 1 ? readSnapshot(`${publicStoragePrefix}events:1`) : null);
    if (!snapshot || !Array.isArray(snapshot.value)) return false;

    title.textContent = "Saved events";
    addSavedTime(content, snapshot.savedAt);
    addNotice(content, "These public event details are a saved copy. Booking and payments need an internet connection.");
    if (snapshot.value.length === 0) {
      content.append(element("p", "There were no events on the last saved event list."));
      return true;
    }
    const list = element("div", undefined, "offline-event-list");
    snapshot.value.forEach((event) => addEventCard(list, event));
    content.append(list);
    return true;
  }

  function savedEventDetails(eventId) {
    const snapshot = readSnapshot(`${publicStoragePrefix}event:${encodeURIComponent(eventId)}`);
    const event = snapshot?.value?.event;
    if (!event || typeof event !== "object" || event.id !== eventId) return false;

    title.textContent = event.name || "Saved event details";
    addSavedTime(content, snapshot.savedAt);
    addNotice(content, "This is a saved public event page. Tickets, availability, and event details may have changed.");
    const section = element("section", undefined, "offline-record");
    if (event.category) section.append(element("p", event.category, "offline-event-category"));
    section.append(element("p", formatDate(event.starts_at)));
    section.append(element("p", event.venue || "Venue not available"));
    if (event.seller_legal_name) section.append(element("p", `Sold by ${event.seller_legal_name}`));
    if (event.description) {
      section.append(element("h2", "About this event"));
      section.append(element("p", event.description));
    }
    if (Array.isArray(event.ticket_types) && event.ticket_types.length > 0) {
      section.append(element("h2", "Ticket types (saved prices)"));
      event.ticket_types.forEach((ticket) => {
        if (!ticket || typeof ticket.name !== "string" || !Number.isFinite(ticket.price_ugx)) return;
        section.append(element("p", `${ticket.name} · UGX ${Number(ticket.price_ugx).toLocaleString("en-UG")}`));
      });
    }
    addNotice(section, "Ticket booking and payment are unavailable offline.");
    content.append(section);
    const link = element("a", "Back to saved events");
    link.href = "/events";
    content.append(link);
    return true;
  }

  function savedOrder(userId, reference) {
    const ticketsSnapshot = readSnapshot(`${storagePrefix}user:${encodeURIComponent(userId)}:tickets`);
    const orders = ticketsSnapshot?.value?.orders;
    if (!Array.isArray(orders) || !orders.some((order) => order?.order_reference === reference)) return false;

    const snapshot = readSnapshot(`${storagePrefix}order:${encodeURIComponent(reference)}`);
    const data = snapshot && snapshot.value;
    if (!data || typeof data !== "object" || !data.order) return false;

    title.textContent = data.order.status === "paid" ? "Your saved ticket" : "Saved order status";
    addSavedTime(content, snapshot.savedAt);
    addNotice(content, "This is a saved copy. Ticket use or payment status may have changed since it was saved; check online when possible.");
    const orderSection = element("section", undefined, "offline-record");
    orderSection.append(element("h2", data.ticketData?.event?.name || "Order"));
    orderSection.append(element("p", `Payment: ${String(data.order.status || "unknown").replaceAll("_", " ")}`));
    orderSection.append(element("p", `Reference: ${data.order.order_reference || reference}`));
    if (data.ticketData?.event) {
      orderSection.append(element("p", `${data.ticketData.event.venue || "Venue not available"} - ${formatDate(data.ticketData.event.starts_at)}`));
    }
    content.append(orderSection);

    const tickets = data.ticketData?.tickets;
    if (Array.isArray(tickets)) {
      tickets.forEach((ticket, index) => {
        if (!ticket || typeof ticket.qr_code_data_url !== "string" || !ticket.qr_code_data_url.startsWith("data:image/png;base64,")) return;
        const card = element("article", undefined, "offline-ticket");
        const image = element("img");
        image.src = ticket.qr_code_data_url;
        image.alt = `Saved QR code for ticket ${index + 1}`;
        card.append(image);
        const details = element("div");
        details.append(element("strong", `${ticket.ticket_type || "Ticket"} · ${index + 1}`));
        details.append(element("p", `Ticket code: ${ticket.ticket_code || "Unavailable"}`));
        details.append(element("p", `Status when saved: ${ticket.status || "unknown"}`));
        const download = element("a", "Download saved QR");
        download.href = ticket.qr_code_data_url;
        download.download = `pasipay-ticket-${index + 1}-qr.png`;
        details.append(download);
        card.append(details);
        content.append(card);
      });
    } else {
      addNotice(content, "Ticket QR details were not saved on this device. Open this order online to save them for later.");
    }
    return true;
  }

  function showUnavailable() {
    title.textContent = "You're offline";
    content.append(element("p", "Reconnect to refresh PasiPay. A saved copy will appear here if you opened this page online on this device."));
  }

  const path = window.location.pathname;
  let shown = false;
  if (path === "/" || path === "") {
    shown = savedHome();
  } else if (path === "/events" || path === "/events/") {
    shown = savedEvents();
  } else if (path.startsWith("/events/")) {
    try {
      shown = savedEventDetails(decodeURIComponent(path.slice("/events/".length)));
    } catch (error) {
      console.error("PasiPay could not identify the saved event.", error);
    }
  } else if (activeUserId && (path === "/profile" || path === "/profile/")) {
    shown = savedProfile(activeUserId);
  } else if (activeUserId && (path === "/my-tickets" || path === "/my-tickets/")) {
    shown = savedTickets(activeUserId);
  } else if (activeUserId && path.startsWith("/order/")) {
    try {
      shown = savedOrder(activeUserId, decodeURIComponent(path.slice("/order/".length)));
    } catch (error) {
      console.error("PasiPay could not identify the saved order.", error);
    }
  }
  if (!shown) showUnavailable();
})();
