export type Address = {
  _id: string;
  label?: string;
  name: string;
  phone: string;
  address: string;
  city: string;
  state?: string;
  pincode: string;
};

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "processing"
  | "packed"
  | "shipped"
  | "out_for_delivery"
  | "delivered"
  | "cancelled";

export const statusLabels: Record<string, string> = {
  pending: "Order Placed",
  confirmed: "Order Confirmed",
  processing: "Preparing Your Order",
  packed: "Packed",
  shipped: "Shipped",
  out_for_delivery: "Out for Delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

export const statusDescription: Record<string, string> = {
  pending: "We've received your order.",
  confirmed: "Your order has been confirmed.",
  processing: "Our team is preparing your fresh products.",
  packed: "Your order is packed and ready to go.",
  shipped: "Your order is on its way.",
  out_for_delivery: "Your order is arriving today.",
  delivered: "Your order has been delivered.",
  cancelled: "This order has been cancelled.",
};

export function formatStatus(status?: string) {
  return statusLabels[status || "pending"] || status || "Order Placed";
}

export function formatAddress(address?: Address | null) {
  if (!address) return "";

  return [
    address.address,
    address.city,
    address.state,
    address.pincode,
  ]
    .filter(Boolean)
    .join(", ");
}