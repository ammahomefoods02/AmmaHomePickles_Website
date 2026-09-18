export function getToken() {
  return localStorage.getItem("token");
}

export function setToken(token: string) {
  localStorage.setItem("token", token);
}

export function removeToken() {
  localStorage.removeItem("token");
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