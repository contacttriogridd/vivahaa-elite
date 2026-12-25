# Reference Content Inventory — vivahaa-elite.vercel.app

Audited: 2026-12-07. Source: the deployed site's HTML shell plus every JavaScript bundle it loads
(`index-*.js`, the five lazily loaded registration-step chunks, `i18n-*.js`). The site is a
client-rendered single-page app with no URL routes; pages are switched in memory
(`home`, `register`, `premium-login`, dashboard), so the bundles are the complete content source.

This file records **business content and information only**. No layout, colour, typography or
component from the reference was carried over. Status column:

- **Kept**: used as-is in the new application (grammar tidied where needed).
- **Kept (admin-review)**: seeded but unpublished until an administrator confirms it is genuine.
- **Placeholder**: information the reference does not contain. An editable CMS/settings value
  exists and is flagged for the administrator.

## 1. Brand and positioning

| Item | Reference content | Status |
|---|---|---|
| Name | Vivahaa Elite / Vivahaa Elite Matrimony (Tamil: விவாஹா எலைட்) | Kept |
| Tagline | "Where Sacred Tradition Meets Timeless Union" (Tamil: புனித மரபும் காலமற்ற இணைவும்) | Kept |
| Descriptor | "Premium AI-Powered Matrimony Platform"; meta: "Premium matchmaking for discerning individuals" | Kept |
| Eyebrow | "Tamil Matrimony · Est. Kongu Nadu" | Kept |
| Hero | "Where sacred tradition meets a life well matched" / "A small, carefully kept register of families across the Kongu belt. Every profile verified by hand, every introduction made with care." | Kept |
| CTAs | "Begin Your Journey", "Already a member" | Kept |
| Languages | English and Tamil (full UI string set in both) | Kept |
| Region served | Coimbatore, Tirupur, Erode, Namakkal, Salem, Dindigul (with lat/lng for radius search) | Kept |

## 2. "Why Vivahaa Elite" (four promises)

1. **Verified by hand**: every profile is checked by a person before it appears. No bots, no bought listings, no duplicate accounts.
2. **Family first**: built for the way these decisions are actually made, with parents and elders in the room.
3. **Discretion by default**: marital history, documents, family numbers and finances stay private unless the member decides otherwise.
4. **Horoscope, done properly**: charts calculated from real birth data, never estimated. Matching is offered, never imposed.

Status: Kept. Item 4 also sets an engineering rule: the platform must not estimate planetary
positions. The new build computes porutham only from the nakshatra and rasi a member states,
and leaves chart generation disabled until an ephemeris service is configured.

## 3. How it works ("Three steps, and no hurry")

1. **Register your profile**: share as much or as little as you wish. Sensitive details stay private from the start.
2. **We verify, then introduce**: a person reviews your profile, then brings you a small number of considered matches.
3. **Families meet**: we step back. Conversations happen on your terms, at your pace, with your family.

Status: Kept.

## 4. Membership plans (all billed per 30 days)

| Group | Plan | Price (INR) | Features | Elite benefits |
|---|---|---|---|---|
| Standard | Silver | 499 | 50 profile views/month · Basic filters · Email support | — |
| Standard | **Gold** (marked "Recommended") | 699 | Unlimited views · Advanced filters · Priority support | — |
| Standard | Diamond | 899 | All Gold features · Horoscope match · Dedicated relationship manager | — |
| Elite | Platinum | 1,499 | Curated matches · Concierge service · Exclusive events | Dedicated relationship manager; human-assisted handpicked matches, not just algorithmic; priority profile visibility; unlimited direct messaging with no interest-approval gate; AI horoscope matchmaking access; Elite-only support line |
| Elite | Platinum Plus | 2,499 | All Platinum features · Personal matchmaker · VIP lounge access | Everything in Platinum; personal matchmaker (not just a relationship manager); video-call verification badge; early access to new profiles in your preference set; priority profile boosting |

Section headings: "Choose the level of attention you want" (Standard), "For families who want a
matchmaker, not a directory" (Elite). CTAs: "Get started", "Request an introduction".
Payment provider: Razorpay (order + checkout + server verification).
Status: Kept. A **Free** tier is not in the reference; it is added as an admin-editable plan
flagged as new (see §13).

Feature gates found in the member app: "Seeing who viewed your profile is an Elite feature";
profile edits are limited per month ("N of M edits left this month"); AI best-match needs
nakshatra, rashi and partner preferences.

## 5. Wedding service categories (exact list, in reference order)

Invitation · Venue · Catering · Photography · Decor · Makeup · Honeymoon · Iyer/Purohit ·
Nadhaswaram-Vaathiyam · Hotel · Travel · Wedding Planner · DJ · Car Rental · Florist

Status: Kept as the marketplace's top-level categories. No generic taxonomy replaces them.
Vendor attributes seen: vendor ID generated from category + sequence, tier (Elite vendors are
labelled "Prestige", standard "Services"), starting price, commission %, verification flag,
rating and review count, bookings, contact phone, login email. Vendor booking states in the
reference: ongoing, completed, rejected, under valuation. Vendors accept or decline enquiries and
see earnings, paid-booking counts, ratings and a monthly enquiries/bookings chart.

No real vendor listings exist in the reference (all were generated demo data). None are seeded.

## 6. Dealers (franchise partners), as the reference defines them

Dealers are **matrimony franchise or agent partners**, not product sellers:

- Each dealer has a **dealer code** (e.g. `DEAL02`); members register under a dealer code.
- Dealer sees their referred members, each member's plan and fee status (paid/unpaid).
- Dealer earns a **commission %** (8% in the demo record) and sees total earned and pending commission.
- Dealer can **send reminders** to members (reasons from a catalog, e.g. fee due, incomplete profile).
- Dealer can **suggest same-tier matches** to a member.
- Dealer KYC documents: Aadhaar, PAN, GST certificate.

Status: Kept. The new Dealer / Service Partner portal implements this model and adds the
listing, enquiry and order features the project brief asks for.

## 7. Administration (as the reference structures it)

- Staff roles: **HR / Full Admin**, **User Management**, **Vendor Management**, **Dealer
  Management** (also "Moderator: View & Approve Only"). Kept as permission presets.
- Modules: Overview ("Command Center"), Users, Engagement, Post-Match, Dealers, Vendors,
  Employees, Packages, Gifts, Horoscope, Payments, Enquiries, Reports, Audit Log, Settings.
- Audit actions: approve/reject/suspend/activate/edit user, approve/suspend vendor, edit package,
  add/remove dealer, dispatch gift, generate report, login, logout, bulk export.
- Reports export to PDF, Excel, CSV.
- Settings: timezone (Asia/Kolkata default), session timeout (30 minutes), maximum login attempts,
  notification toggles (Email on approval, SMS on match, Renewal reminder 7 days and 1 day,
  Gift dispatch alert).
- Statuses used: Active, Approved, Pending, Suspended, Rejected, Paid, Unpaid, Verified,
  Failed, Refunded, Confirmed, Completed, Cancelled, Open, Converted, Closed, Resolved.

### 7.1 Wedding-completion gifts (Standard and Elite members)

Gift catalog: Gift Hamper (curated wedding gift hamper), Personalized Greeting Card (custom
printed card), Couple Certificate (Vivahaa Elite marriage certificate), Flower Bouquet (fresh
flower arrangement), Luxury Couple Watch Set, Premium Leather Album (150–200 photos), Premium Wall
Frame (custom couple portrait), Luxury Silver Gift (925 silver blessing set), Premium Honeymoon
Voucher (5-star resort voucher), Luxury Home Decor Gift. Dispatch couriers: DTDC, FedEx, India
Post, Delhivery, with a tracking number.
Status: Kept (admin module). Gift values are not stated and are not invented.

### 7.2 Horoscope (porutham) management

The ten poruthams compared: Dina, Gana, Mahendra, Stree Deergha, Yoni, Rasi, Rasyadhipati, Vasya,
Rajju, Vedha. Results show "Check Required" and "Needs Review" states.
Status: Kept. Computed only from stated nakshatra and rasi.

## 8. Registration: five steps (reference field set)

| Step | Title | Fields |
|---|---|---|
| 1 | Basic & Contact Details: "Create your trusted identity" | Full name, gender, date of birth (age computed), mobile, email, password + confirm, preferred language (English/Tamil), city/state, marital status, has children (with age and whether they live with you), divorce-decree confirmation, widow(er) declaration |
| 2 | Religion, Community & Background: "Community, physical profile, and horoscope" | Religion, caste, subcaste, kulam/koottam (Kongu Vellalar Gounder only), mother tongue, height, weight, blood group, complexion (optional), disability status (optional), birth time, birth place, nakshatra, rasi, "no horoscope chart" flag |
| 3 | Education, Career & Family: "Career, lifestyle, and family background" | Qualification, occupation, annual income, father and mother (name, occupation, phone; phones stay private), family type, siblings (name, gender, marital status), food preference, hobbies, interests, languages known |
| 4 | Assets, Photos & Preferences: "Asset range, photo, and who you're looking for" | Total asset value range (private by default), profile photo, partner age, partner religion, partner location |
| 5 | Membership & Payment: "Choose your package and complete payment" | Plan selection, terms acceptance, Razorpay payment |

Progress is saved as a server-side draft token so registration can resume.

Option lists:
- Marital status: Never Married, Divorced, Awaiting Divorce, Widowed / Widower.
- Complexion: Fair, Wheatish, Wheatish Brown, Dusky, Dark. **Not carried over** as a search or
  ranking attribute (see the project brief's rule on protected characteristics). It is not collected.
- Asset ranges: Below ₹1 Cr, ₹1–5 Cr, ₹5–10 Cr, ₹10–20 Cr, ₹20–50 Cr, ₹50–100 Cr, ₹100–200 Cr, ₹200–500 Cr, Above ₹500 Cr.
- Income brackets (search): Below 5 LPA, 5–10 LPA, 10–20 LPA, 20–50 LPA, 50 LPA+.
- Religions: Hindu, Christian, Muslim, Sikh, Jain, Buddhist, Parsi, Inter-religion / No preference, Other.
- Castes (Tamil Nadu BC/MBC list as attested by the reference): Hindu (21), including Kongu Vellalar
  Gounder, which opens the kulam selector; Muslim (3): Ansar, Dudekula, Labbai.
- Kongu kulams: 152 entries, some with Tamil names and aliases (full list in
  `packages/shared/src/data/taxonomy.json`). Reference note kept verbatim in meaning: "Marriage
  within the same kulam/koottam is traditionally prohibited in this community. We show this for
  your information only; it does not restrict who you can view or contact."
- Nakshatras (27) and rasis (12): full lists kept.
- Search sort orders: newest, recently active, age ascending, age descending.

## 9. Member application features (reference)

Browse profiles with filters (age range, religion, caste, subcaste, mother tongue, marital status,
location, radius from city in km, education, occupation, food preference, nakshatra, rashi, has
photo, verified only, income bracket, family type, lifestyle, minimum compatibility), like / pass,
mutual like becomes a match ("It's a match!"), matches and chat, who viewed me / profiles I viewed,
passed profiles, AI best match, edit profile with a monthly edit allowance, verification badges
(ID, photo, video).

## 10. Authentication (reference)

Email + password with strength meter (8+ chars, upper, lower, number, symbol), remember me,
caps-lock warning, Google sign-in, email OTP password reset (6-digit code, resend timer), account
lock after failed attempts, session expiry. Apple, Microsoft and phone login appear only as
buttons and are not implemented in the reference; they are **not** carried over.

## 11. Footer and legal

Contact block lists the six cities only. Members links: Register, Sign in. Legal: Privacy Policy,
Terms of Service (also Cookie Policy, Safety Tips). © Vivahaa Elite Matrimony.

## 12. Content found but not carried over

| Content | Reason |
|---|---|
| Six success stories (Aravind & Priya, Karthik & Deepa, Suresh & Kavitha, Vijay & Meena, Senthil & Nithya, Ganesh & Sowmya) | They sit inside the reference's generated demo dataset and share names with its fake users. Seeded as **unpublished testimonials** that an admin must verify before they appear (Kept, admin-review). |
| Famous-person marriage quotes ("Daily Wisdom") | Generic filler, not business content. |
| "100% Verified Profiles", "Satisfaction" stats, "92% horoscope compatibility with Priya" | Hard-coded claims with no data behind them. The new site shows only live database counts. |
| "Protected by AES-256 & 2FA Ready" | Unverifiable security claim. |
| Demo credentials (`Admin@123`, `Demo@123`) | Never used. |
| Complexion field | Protected physical attribute; excluded from matching and search. |

## 13. Information the reference does not contain (placeholders flagged for the admin)

Business legal name and registration/GST number · registered office address · support phone ·
support email · WhatsApp number · social media links · privacy policy and terms text · refund
policy · FAQ content · About-page story · real vendor listings · gift values · commission defaults
for vendors · Free-plan limits · GST rate for invoices.

Each one has a CMS or Platform Settings entry marked `needsAdminReview: true`. The admin dashboard
lists all unreviewed entries until they are confirmed.
