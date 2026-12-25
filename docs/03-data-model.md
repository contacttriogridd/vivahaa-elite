# Data model

The schema is in [apps/api/prisma/schema.prisma](../apps/api/prisma/schema.prisma) (81 tables), and every change ships as a Prisma migration in `apps/api/prisma/migrations`. The diagrams below show tables and foreign keys, grouped by area; columns are left out. `||--o|` is one-to-one and `||--o{` is one-to-many.

General rules:

- Money is stored as whole rupees (`Int`). The Razorpay API receives paise (rupees × 100).
- Dates that mean a calendar day (date of birth, event date, availability) are stored at midnight UTC and treated as dates, not instants. Times are shown in IST.
- Files (photos, documents, logos) live in `StoredFile`, with a purpose and a visibility. Private files are served only through signed links that expire.
- Status changes on bookings, interests and subscriptions are recorded in history tables. Staff actions are recorded in `AdminAuditLog`.
- A deletion request sets `deletionRequestedAt`. After a 14-day grace period, during which the member can cancel, an hourly job erases or anonymises the personal data. Payments, invoices and commissions are kept, linked only to the anonymised account.

## Accounts, access and notifications

```mermaid
erDiagram
  User ||--o| StaffProfile : "staff details"
  User ||--o{ StaffPermission : "granted"
  User ||--o{ Session : "signed in on"
  User ||--o{ OAuthAccount : "Google link"
  User ||--o{ VerificationToken : "OTP codes (hashed)"
  User ||--o{ LoginAttempt : ""
  User ||--o{ ConsentRecord : "terms, privacy, marketing"
  User ||--o{ StoredFile : "owns"
  User ||--o{ AdminAuditLog : "acted"
  User ||--o{ Notification : "receives"
  Notification ||--o{ NotificationDelivery : "email / SMS / WhatsApp"
  User ||--o{ NotificationPreference : ""
  Business ||--o{ User : "referred members (dealer code)"
```

`User.role` is one of CUSTOMER, VENDOR, DEALER, STAFF or SUPER_ADMIN. Registration endpoints set it, and it is never read from the request. `StaffPermission` holds one row per granted section.

## Matrimony

```mermaid
erDiagram
  User ||--o| MatrimonialProfile : ""
  MatrimonialProfile ||--o| Education : ""
  MatrimonialProfile ||--o| Profession : ""
  MatrimonialProfile ||--o| FamilyDetails : ""
  MatrimonialProfile ||--o| LifestyleDetails : ""
  MatrimonialProfile ||--o| HoroscopeDetails : "stated nakshatra / rasi"
  MatrimonialProfile ||--o| PartnerPreference : ""
  MatrimonialProfile ||--o| ProfilePrivacy : "who sees photos, contact"
  MatrimonialProfile ||--o{ ProfilePhoto : "moderated"
  MatrimonialProfile ||--o{ ProfileVerification : "ID, education, income"
  MatrimonialProfile ||--o{ ProfileInterest : "sent / received"
  ProfileInterest ||--o{ InterestEvent : "history"
  MatrimonialProfile ||--o{ ShortlistedProfile : ""
  MatrimonialProfile ||--o{ BlockedProfile : ""
  MatrimonialProfile ||--o{ ProfileReport : "reported / reporter"
  MatrimonialProfile ||--o{ ProfileView : "plan quota"
  MatrimonialProfile ||--o{ ContactView : "plan quota"
  MatrimonialProfile ||--o{ ProfileEdit : "plan quota"
  MatrimonialProfile ||--o{ MatchRecommendation : ""
  MatrimonialProfile ||--o{ SavedSearch : ""
  Conversation ||--o{ ConversationParticipant : ""
  User ||--o{ ConversationParticipant : ""
  Conversation ||--o{ Message : ""
  Message ||--o{ MessageAttachment : ""
  ProfilePhoto }o--|| StoredFile : ""
```

Compatibility scores and their explanations are computed when a profile is opened. The `CompatibilityResult` table was created as a cache, but the current code does not use it, and it stays empty.

## Membership, payments and money

```mermaid
erDiagram
  MembershipPlan ||--o{ MembershipFeature : "key / value"
  MembershipPlan ||--o{ Subscription : ""
  User ||--o{ Subscription : ""
  Subscription ||--o{ SubscriptionHistory : ""
  User ||--o{ Payment : ""
  Subscription ||--o{ Payment : "membership"
  Booking ||--o{ Payment : "advance / balance"
  Order ||--o{ Payment : "order"
  Payment ||--o{ Refund : ""
  Payment ||--o| Invoice : "issued on capture"
  Payment ||--o{ Transaction : "ledger"
  Refund ||--o{ Transaction : "ledger"
  Business ||--o{ Commission : ""
  Payment ||--o{ Commission : ""
```

- A `Payment` is created when Razorpay checkout starts. It is marked captured only from a verified checkout signature followed by a provider lookup, or from a signed webhook.
- `WebhookEvent` stores every provider event by its id, so a repeated event has no further effect.
- `MembershipFeature` stores plan limits as text values: numbers, `true`/`false`, or `-1` for unlimited.

## Marketplace and wedding planning

```mermaid
erDiagram
  User ||--o| Business : "owner (vendor or dealer)"
  Business }o--o{ BusinessCategory : "categories"
  Business ||--o{ BusinessVerification : "documents"
  Business ||--o{ Service : "vendor"
  Service ||--o{ ServicePackage : ""
  Business ||--o{ ServiceImage : "portfolio"
  Business ||--o{ DealerProduct : "dealer"
  DealerProduct ||--o| DealerInventory : "stock"
  Business ||--o{ BusinessAvailability : "blocked dates"
  Business ||--o{ BusinessReview : ""
  Business ||--o{ DealerReminder : ""
  User ||--o{ Enquiry : "customer"
  Business ||--o{ Enquiry : ""
  Enquiry ||--o{ EnquiryMessage : ""
  Enquiry ||--o{ Quotation : "revisions"
  Quotation ||--o{ QuotationItem : ""
  Enquiry ||--o| Booking : "vendor, dated"
  Quotation ||--o| Booking : "accepted"
  Booking ||--o{ BookingItem : ""
  Booking ||--o{ BookingStatusHistory : "11 states"
  Booking ||--o| BusinessReview : "after completion"
  Enquiry ||--o| Order : "dealer"
  Order ||--o{ OrderItem : ""
  Order ||--o| BusinessReview : "after delivery"
  User ||--o| WeddingPlan : ""
  WeddingPlan ||--o{ WeddingChecklist : ""
  WeddingPlan ||--o{ WeddingPlanVendor : "saved businesses"
```

How double bookings are prevented:

- `Business.dailyCapacity` is how many events a vendor takes on one date.
- Before a booking reaches a state that holds the date, a transaction locks the business row (`SELECT … FOR UPDATE`) and counts the bookings that already hold that date.
- Those states are AWAITING_PAYMENT, CONFIRMED and IN_PROGRESS.

## Content, support and operations

```mermaid
erDiagram
  CMSPage ||--o{ CMSSection : "en + ta content"
  Testimonial }o--o| StoredFile : "photo (with consent)"
  User ||--o{ SupportTicket : "raised"
  User ||--o{ SupportTicket : "assigned staff"
  SupportTicket ||--o{ SupportMessage : "replies and internal notes"
  GiftCatalogItem ||--o{ GiftDispatch : ""
  User ||--o{ GiftDispatch : "recipient"
```

- `FAQ`, `PlatformSetting` and `ContactSubmission` stand alone.
- `needsAdminReview` marks seeded values that came from the reference site or that nobody has confirmed. It is cleared when an administrator saves the item. What it does while set depends on the table:
  - `CMSSection` and `FAQ`: the item is not published.
  - `Testimonial`: new stories start flagged. A story is shown only when it is published and the couple's consent is recorded.
  - `MembershipPlan` and `PlatformSetting`: admin screens show a "Check before launch" badge. Plans remain visible to members, because the site cannot work without them, so review their limits before launch.
