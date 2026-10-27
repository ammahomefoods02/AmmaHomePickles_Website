export function getToken() {
  return null;
}

export function setToken(token: string) {
  // Authentication now uses an HttpOnly cookie; never persist bearer tokens.
}

export function removeToken() {
  // No browser-stored authentication token to remove.
}

export function getLastOrder() {
  return localStorage.getItem("lastOrder");
}

export function setLastOrder(orderNumber: string) {
  localStorage.setItem("lastOrder", orderNumber);
}

export function clearLastOrder() {
  localStorage.removeItem("lastOrder");
}