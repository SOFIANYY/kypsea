import { API_URL } from "./config";

export type User = {
  id: number;
  email: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
};

export type Role = "owner" | "renter";

export type Rating = { average: number; count: number };

export type Review = {
  id: number;
  rating: number;
  comment: string;
  createdAt: string;
  revieweeRole: Role;
  reviewerId: number;
  reviewerName: string;
  photos: SpotPhoto[];
};

export type Profile = {
  id: number;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
  memberSince: string;
  spotCount: number;
  ratings: { owner: Rating | null; renter: Rating | null };
};

export type Period = { from: Date; to: Date };

export type PlaceSuggestion = {
  id: string;
  label: string;
  sublabel: string;
  latitude: number;
  longitude: number;
};

export type RentalStatus = "requested" | "awaiting_payment" | "confirmed" | "declined" | "cancelled" | "expired";

export type Checkout = {
  clientSecret: string;
  stripeAccountId: string;
  publishableKey: string;
  ownerAmount: number;
  feeAmount: number;
  total: number;
  currency: string;
};

export type Rental = {
  id: number;
  conversationId: number;
  spotId: number;
  spotTitle: string;
  spotAddress: string;
  otherId: number;
  otherName: string;
  startsAt: string;
  endsAt: string;
  status: RentalStatus;
  payBy: string | null;
  role: Role;
  reviewed: boolean;
  canReview: boolean;
};

export type SpotType = "garage" | "underground" | "driveway" | "courtyard" | "outdoor";

export type Spot = {
  id: number;
  ownerId: number;
  ownerName: string;
  ownerRating: number | null;
  ownerRatingCount: number;
  title: string;
  description: string;
  address: string;
  postalCode: string;
  city: string;
  countryCode: string;
  lat: number;
  lng: number;
  pricePerHour: number | null;
  pricePerDay: number | null;
  currency: string;
  locationExact?: boolean;
  spotType: SpotType;
  isCovered: boolean;
  hasEvCharging: boolean;
  maxHeightM: number | null;
  availability: string;
  available: boolean;
  photos: SpotPhoto[];
};

export type SpotPhoto = { id: number; url: string };

export type SpotCalendar = {
  blocks: { id: number; startsAt: string; endsAt: string }[];
  bookings: { startsAt: string; endsAt: string; status: RentalStatus }[];
};

export type RateUnit = "hour" | "day";

export type NewSpot = {
  title: string;
  description: string;
  address: string;
  postalCode: string;
  city: string;
  countryCode: string;
  lat: number;
  lng: number;
  pricePerHour: number | null;
  pricePerDay: number | null;
  spotType: SpotType;
  isCovered: boolean;
  hasEvCharging: boolean;
  maxHeightM: number | null;
  availability: string;
};

export type MapBounds = { minLat: number; maxLat: number; minLng: number; maxLng: number };

export type PayoutDetails = {
  firstName: string;
  lastName: string;
  iban: string;
  phone?: string;
  birthYear?: number;
  birthMonth?: number;
  birthDay?: number;
  address?: string;
  city?: string;
  postalCode?: string;
  termsAccepted?: boolean;
};

export type MessageKind = "text" | "rental";

export type MessageAttachment = {
  id: number;
  url: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
};

export type ChatFile = {
  uri: string;
  name: string;
  mimeType: string;
};

export type ChatMessage = {
  id: number;
  conversationId: number;
  senderId: number;
  kind: MessageKind;
  body: string;
  spotId: number | null;
  spotTitle: string | null;
  rentalId: number | null;
  rentalStatus: RentalStatus | null;
  createdAt: string;
  attachments?: MessageAttachment[];
};

export type Conversation = {
  id: number;
  otherId: number;
  otherName: string;
  otherAvatarUrl: string | null;
  unread: number;
  updatedAt: string;
  lastMessage: Pick<
    ChatMessage,
    "id" | "senderId" | "kind" | "body" | "rentalStatus" | "spotTitle" | "createdAt" | "attachments"
  > | null;
};

export class ApiError extends Error {
  constructor(public code: string, message?: string) {
    super(message ?? code);
  }
}

function parseBody<T>(text: string, status: number): T {
  const data = text ? JSON.parse(text) : {};
  if (status < 200 || status >= 300) {
    throw new ApiError(data.code || "UNKNOWN", data.error);
  }
  return data as T;
}

async function request<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { ...options, headers });
  } catch {
    throw new ApiError("NETWORK");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(data.code || "UNKNOWN", data.error);
  }
  return data as T;
}

function filePart(file: ChatFile) {
  return {
    uri: file.uri,
    name: file.name,
    type: file.mimeType,
  };
}

function photoPart(uri: string) {
  const ext = uri.split(".").pop()?.split("?")[0]?.toLowerCase() ?? "jpg";
  const safe = ext === "png" || ext === "webp" || ext === "jpg" || ext === "jpeg" ? ext : "jpg";
  return {
    uri,
    name: `photo.${safe === "jpeg" ? "jpg" : safe}`,
    type: safe === "png" ? "image/png" : safe === "webp" ? "image/webp" : "image/jpeg",
  };
}

/** React Native's fetch + FormData is unreliable; XHR sets the multipart boundary correctly. */
function uploadFile<T>(path: string, token: string, fileUri: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const body = new FormData();
    body.append("photo", photoPart(fileUri) as unknown as Blob);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}${path}`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.onload = () => {
      try {
        resolve(parseBody<T>(xhr.responseText, xhr.status));
      } catch (err) {
        reject(err instanceof ApiError ? err : new ApiError("UNKNOWN"));
      }
    };
    xhr.onerror = () => reject(new ApiError("NETWORK"));
    xhr.ontimeout = () => reject(new ApiError("NETWORK"));
    xhr.timeout = 60000;
    xhr.send(body);
  });
}

export const api = {
  register: (body: { username: string; email: string; password: string }) =>
    request<{ needsVerification: true; email: string }>("/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  verifyEmail: (token: string) =>
    request<{ token: string; user: User }>("/auth/verify-email", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  resendVerification: (email: string) =>
    request<{ ok: true }>("/auth/resend-verification", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  logout: (token: string) => request<{ ok: true }>("/auth/logout", { method: "POST", token }),
  login: (body: { identifier: string; password: string }) =>
    request<{ token: string; user: User }>("/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  googleConfig: () =>
    request<{ clientId: string | null; iosClientId: string | null; androidClientId: string | null }>(
      "/auth/google/config"
    ),
  google: (credential: string) =>
    request<
      | { token: string; user: User }
      | { needsUsername: true; signupToken: string; email: string; suggestedUsername: string }
    >("/auth/google", {
      method: "POST",
      body: JSON.stringify({ credential }),
    }),
  googleUsername: (signupToken: string, username: string) =>
    request<{ token: string; user: User }>("/auth/google/username", {
      method: "POST",
      body: JSON.stringify({ signupToken, username }),
    }),
  apple: (idToken: string, nonce: string, fullName?: { firstName?: string; lastName?: string }) =>
    request<
      | { token: string; user: User }
      | { needsUsername: true; signupToken: string; email: string; suggestedUsername: string }
    >("/auth/apple", {
      method: "POST",
      body: JSON.stringify({ idToken, nonce, fullName }),
    }),
  appleUsername: (signupToken: string, username: string) =>
    request<{ token: string; user: User }>("/auth/apple/username", {
      method: "POST",
      body: JSON.stringify({ signupToken, username }),
    }),
  me: (token: string) => request<{ user: User }>("/me", { token }),
  spots: (bounds?: MapBounds, period?: Period, token?: string | null) => {
    const params = new URLSearchParams();
    if (bounds) {
      params.set("minLat", String(bounds.minLat));
      params.set("maxLat", String(bounds.maxLat));
      params.set("minLng", String(bounds.minLng));
      params.set("maxLng", String(bounds.maxLng));
    }
    if (period) {
      params.set("from", period.from.toISOString());
      params.set("to", period.to.toISOString());
    }
    const query = params.toString();
    return request<{ spots: Spot[] }>(`/spots${query ? `?${query}` : ""}`, { token });
  },
  places: (query: string, lang: string, near?: { latitude: number; longitude: number } | null) => {
    const params = new URLSearchParams({ q: query, lang });
    if (near) {
      params.set("lat", String(near.latitude));
      params.set("lng", String(near.longitude));
    }
    return request<{ places: PlaceSuggestion[] }>(`/places?${params}`);
  },
  bookSpot: (token: string, spotId: number, period: Period, unit?: RateUnit) =>
    request<{ conversationId: number; rental: Rental }>(`/spots/${spotId}/rentals`, {
      method: "POST",
      token,
      body: JSON.stringify({
        startsAt: period.from.toISOString(),
        endsAt: period.to.toISOString(),
        unit,
      }),
    }),
  createSpot: (token: string, body: NewSpot) =>
    request<{ spot: Spot }>("/spots", {
      method: "POST",
      token,
      body: JSON.stringify(body),
    }),
  updateSpot: (token: string, spotId: number, body: NewSpot) =>
    request<{ spot: Spot }>(`/spots/${spotId}`, {
      method: "PATCH",
      token,
      body: JSON.stringify(body),
    }),
  spot: (spotId: number, token?: string | null) => request<{ spot: Spot }>(`/spots/${spotId}`, { token }),
  uploadPhoto: (token: string, spotId: number, uri: string) =>
    uploadFile<{ photo: SpotPhoto }>(`/spots/${spotId}/photos`, token, uri),
  uploadReviewPhoto: (token: string, reviewId: number, uri: string) =>
    uploadFile<{ photo: SpotPhoto }>(`/reviews/${reviewId}/photos`, token, uri),
  deletePhoto: (token: string, spotId: number, photoId: number) =>
    request<{ ok: true }>(`/spots/${spotId}/photos/${photoId}`, { method: "DELETE", token }),
  orderPhotos: (token: string, spotId: number, ids: number[]) =>
    request<{ spot: Spot }>(`/spots/${spotId}/photos`, {
      method: "PATCH",
      token,
      body: JSON.stringify({ ids }),
    }),
  spotCalendar: (token: string, spotId: number, period: { from: string; to: string }) =>
    request<SpotCalendar>(`/spots/${spotId}/calendar?from=${encodeURIComponent(period.from)}&to=${encodeURIComponent(period.to)}`, {
      token,
    }),
  toggleSpotBlock: (token: string, spotId: number, period: { startsAt: string; endsAt: string; blocked: boolean }) =>
    request<{ blocked: boolean }>(`/spots/${spotId}/blocks`, {
      method: "PUT",
      token,
      body: JSON.stringify(period),
    }),
  conversations: (token: string) =>
    request<{ conversations: Conversation[] }>("/conversations", { token }),
  startConversation: (token: string, spotId: number) =>
    request<{ conversationId: number }>("/conversations", {
      method: "POST",
      token,
      body: JSON.stringify({ spotId }),
    }),
  conversation: (token: string, conversationId: number) =>
    request<{ conversation: Conversation }>(`/conversations/${conversationId}`, { token }),
  messages: (token: string, conversationId: number) =>
    request<{ messages: ChatMessage[]; rentals: Rental[] }>(`/conversations/${conversationId}/messages`, { token }),
  markRead: (token: string, conversationId: number, messageId: number) =>
    request<{ unread: number }>(`/conversations/${conversationId}/read`, {
      method: "POST",
      token,
      body: JSON.stringify({ messageId }),
    }),
  sendChatMessage: (
    token: string,
    conversationId: number,
    body: { text?: string; spotId?: number | null; files?: ChatFile[] }
  ) =>
    new Promise<{ message: ChatMessage }>((resolve, reject) => {
      const form = new FormData();
      if (body.text) form.append("body", body.text);
      if (body.spotId) form.append("spotId", String(body.spotId));
      for (const file of body.files ?? []) {
        form.append("files", filePart(file) as unknown as Blob);
      }
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${API_URL}/conversations/${conversationId}/messages`);
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      xhr.onload = () => {
        try {
          resolve(parseBody<{ message: ChatMessage }>(xhr.responseText, xhr.status));
        } catch (err) {
          reject(err instanceof ApiError ? err : new ApiError("UNKNOWN"));
        }
      };
      xhr.onerror = () => reject(new ApiError("NETWORK"));
      xhr.ontimeout = () => reject(new ApiError("NETWORK"));
      xhr.timeout = 60000;
      xhr.send(form);
    }),
  unread: (token: string) => request<{ count: number }>("/me/unread", { token }),
  reviews: (userId: number, role: Role) =>
    request<{ reviews: Review[] }>(`/users/${userId}/reviews?role=${role}`),
  updateMe: (token: string, body: { displayName: string; bio: string }) =>
    request<{ user: User }>("/me", { method: "PATCH", token, body: JSON.stringify(body) }),
  uploadAvatar: (token: string, uri: string) => uploadFile<{ user: User }>("/me/avatar", token, uri),
  deleteAvatar: (token: string) => request<{ user: User }>("/me/avatar", { method: "DELETE", token }),
  payout: (token: string) => request<{ ready: boolean; testMode: boolean }>("/me/payout", { token }),
  savePayout: (token: string, body: PayoutDetails) =>
    request<{ ready: boolean }>("/me/payout", {
      method: "POST",
      token,
      body: JSON.stringify(body),
    }),
  profile: (userId: number) => request<{ profile: Profile }>(`/users/${userId}`),
  userSpots: (userId: number, token?: string | null) =>
    request<{ spots: Spot[] }>(`/users/${userId}/spots`, { token }),
  spotAvailability: (spotId: number, period: Period) => {
    const params = new URLSearchParams({
      from: period.from.toISOString(),
      to: period.to.toISOString(),
    });
    return request<{ available: boolean }>(`/spots/${spotId}/availability?${params}`);
  },
  bookings: (token: string) =>
    request<{ owned: { spot: Spot; rentals: Rental[] }[]; rented: Rental[] }>("/me/bookings", { token }),
  rentals: (token: string, conversationId: number) =>
    request<{ rentals: Rental[] }>(`/conversations/${conversationId}/rentals`, { token }),
  rentalCheckout: (token: string, rentalId: number) =>
    request<Checkout & { alreadyPaid?: boolean; conversationId?: number }>(`/rentals/${rentalId}/checkout`, {
      method: "POST",
      token,
    }),
  payRental: (token: string, rentalId: number, paymentIntentId: string) =>
    request<{ conversationId: number; rental: Rental }>(`/rentals/${rentalId}/pay`, {
      method: "POST",
      token,
      body: JSON.stringify({ paymentIntentId }),
    }),
  setRentalStatus: (token: string, rentalId: number, status: RentalStatus) =>
    request<{ rental: Rental }>(`/rentals/${rentalId}/status`, {
      method: "POST",
      token,
      body: JSON.stringify({ status }),
    }),
  review: (
    token: string,
    rentalId: number,
    body: { rating: number; comment: string; photos?: string[] }
  ) =>
    new Promise<{ rental: Rental; reviewId: number }>((resolve, reject) => {
      const form = new FormData();
      form.append("rating", String(body.rating));
      form.append("comment", body.comment);
      for (const uri of body.photos ?? []) {
        form.append("photos", photoPart(uri) as unknown as Blob);
      }
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${API_URL}/rentals/${rentalId}/reviews`);
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      xhr.onload = () => {
        try {
          resolve(parseBody<{ rental: Rental; reviewId: number }>(xhr.responseText, xhr.status));
        } catch (err) {
          reject(err instanceof ApiError ? err : new ApiError("UNKNOWN"));
        }
      };
      xhr.onerror = () => reject(new ApiError("NETWORK"));
      xhr.ontimeout = () => reject(new ApiError("NETWORK"));
      xhr.timeout = 60000;
      xhr.send(form);
    }),
};
