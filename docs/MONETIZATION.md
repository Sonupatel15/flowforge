# FlowForge: Monetization, Payments and Selling-Point Analysis

**Status:** research and recommendations as of **28 December 2026**. No code has been changed for any of this.
**Seller profile:** a solo developer, **resident in India**, selling subscriptions to customers worldwide and in India.

> ⚠️ **Not legal or tax advice.** Fees, RBI rules and tax law change often. Several items below are marked *unverified*. Before you collect your first rupee, confirm the India items (GST, purpose code, EDF, income-tax section) with a **Chartered Accountant (CA)** and your **bank's forex desk**.

---

## Contents

1. [Summary: what to do](#1-summary-what-to-do)
2. [Selling-point analysis: why someone would pay](#2-selling-point-analysis-why-someone-would-pay)
3. [Pricing and packaging](#3-pricing-and-packaging)
4. [Payment basics: merchant of record vs. payment gateway](#4-payment-basics-merchant-of-record-vs-payment-gateway)
5. [Every payment platform compared](#5-every-payment-platform-compared)
6. [What each one actually costs you (worked examples)](#6-what-each-one-actually-costs-you-worked-examples)
7. [Recommended setup, stage by stage](#7-recommended-setup-stage-by-stage)
8. [India: legal, tax and banking checklist](#8-india-legal-tax-and-banking-checklist)
9. [Selling to other countries: tax you must not ignore](#9-selling-to-other-countries-tax-you-must-not-ignore)
10. [Monitoring: measuring what actually sells](#10-monitoring-measuring-what-actually-sells)
11. [Getting customers: free and paid channels](#11-getting-customers-free-and-paid-channels)
12. [What the product needs before charging (engineering outline)](#12-what-the-product-needs-before-charging-engineering-outline)
13. [Risks](#13-risks)
14. [Roadmap](#14-roadmap)
15. [Sources](#15-sources)

---

## 1. Summary: what to do

| Decision | Recommendation | Why |
|---|---|---|
| **Business model** | Freemium SaaS. Browser-only use stays free forever. Charge for **cloud, collaboration and analysis** features. | Local mode is the growth engine. Anything that runs only in the browser cannot be enforced anyway (see §12). |
| **Prices** | **Pro $7/mo** ($60/yr). **Team $10 per editor/mo**, with viewers and commenters free. India: **₹299 / ₹449**. | Puts you below Miro ($8–20), Whimsical ($10–20) and Lucidchart ($9–10). You offer system-design analysis that otherwise costs $40–45 (IcePanel, Eraser). |
| **Payments, first** | A **Merchant of Record (MoR)**. Choose **Dodo Payments** (best fit for India: UPI AutoPay, INR, FIRA) or **Paddle** (most established). | The MoR handles VAT, GST and sales tax in every country, so you don't. You also don't need a registered company to start. |
| **Payments, later** | Add **Razorpay** for Indian customers (UPI AutoPay, cheaper) once you have GST registration. Use **Skydo, Briskpe or Wise** for large B2B invoices paid by wire. | Domestic fees fall from about 4.5% to about 2%. Wires cost a flat $16–29 instead of a percentage. |
| **Avoid** | **Lemon Squeezy** (shutting down 31 Mar 2027). **Stripe Managed Payments** (India not eligible). **PayPal** as your main processor. **Gumroad** (10%). **Instamojo** (INR only). | See §5. |
| **India compliance** | Sole proprietorship, a current account, **GST registration + LUT**, export receipts with **e-FIRA**, purpose code **P0807** (confirm with your bank), presumptive tax under **s.58 of the Income-tax Act 2025**. | See §8. |
| **Measurement** | Free stack: **Cloudflare Web Analytics** + **PostHog** (1M events/mo free) + **ChartMogul** (free up to $10k MRR) or ProfitWell (free with Paddle). | See §10. |
| **Main selling point** | *"The system-design whiteboard that checks your architecture."* That covers lint, health rules, failure what-if, cost estimates and IaC import, at drawing-tool prices. | See §2. |

---

## 2. Selling-point analysis: why someone would pay

### 2.1 What FlowForge has today (from the codebase)

| Capability | Where in the code | Who cares |
|---|---|---|
| **Architecture lint**: circular dependencies and rule violations, shown as badges on the canvas | `apps/web/src/lib/architectureLint.ts`, `LintBadgesOverlay.tsx` | Architects, tech leads |
| **Custom health rules** per sheet (e.g. "every database needs ≥ 2 replicas") | `healthRules.ts`, `HealthRulesEditor.tsx` | Platform and SRE teams |
| **Failure what-if**: mark components as down and see what can no longer be reached | `whatIf.ts`, `WhatIfPanel.tsx` | SRE, interview candidates |
| **Monthly cost estimates** per node, frame and swimlane | `cost.ts` | Startups, FinOps |
| **"What reaches this?"** and flow analysis that generates stories | `flowAnalysis.ts` | Everyone explaining a system |
| **Import from code**: Terraform, Kubernetes, CloudFormation, Structurizr, PlantUML (incl. C4), Docker Compose, OpenAPI, Mermaid, draw.io, Excalidraw | `iacImport.ts`, `infraImport.ts`, `mermaidInterop.ts`, `excalidrawInterop.ts` | DevOps, teams migrating from other tools |
| **Exports**: PNG/SVG, PDF, an interactive HTML report, Markdown, CSV, WebM walkthrough video, draw.io, Excalidraw, Mermaid | `exportReport.ts`, `drawioExport.ts`, … | Consultants (client deliverables) |
| **AI agent instructions**: a document that hands the diagram to coding agents | `agentInstructions.ts` | AI-assisted developers (a growing segment) |
| **Presentation and story mode, 3D explain view**, laser pointer, workshop timer, dot voting | `present/`, `view3d/`, `voting.ts`, `WorkshopTimer.tsx` | Teachers, workshop facilitators |
| **Version history with visual diff**, per-sheet activity log | `versionDiff.ts`, `VersionHistoryDialog.tsx`, `activityRepository.ts` | Teams |
| **Local-first**: no account needed, offline-capable PWA, sync on reconnect | `localDb.ts`, `offlineQueue.ts`, `syncEngine.ts` | Privacy-minded users, flaky connections |
| **Accounts and sharing**: view/comment/edit roles, live presence, email invites, Google sign-in | `routes/members.ts`, `boardRoom.ts` | Teams |
| **Very cheap to run**: Cloudflare Workers + D1 | `wrangler.toml` | You (high gross margin) |

### 2.2 Where FlowForge sits among competitors

| Tool | Paid price (per user/mo) | What it is | Analyses the architecture? |
|---|---|---|---|
| draw.io | Free | General diagrams | No |
| Excalidraw+ | $6 | Sketchy whiteboard | No |
| Miro | $8 / $20 | General whiteboard | No |
| Lucidchart | $9–10 (≈$15 monthly, *3rd-party*) | General diagrams | Limited |
| Whimsical | $10 / $20 | Flowcharts, docs | No |
| **FlowForge (proposed)** | **$7 / $10** | **System-design whiteboard** | **Yes: lint, rules, what-if, cost** |
| IcePanel | $40 / $80 per editor | C4 architecture modelling | Yes (models, not freeform) |
| Eraser.io | $45 ($60 monthly) | Diagrams-as-code + AI | Partly |

**The gap:** cheap tools only draw. Tools that understand architecture cost $40 or more per editor. FlowForge can be **"IcePanel-level insight at Miro-level price, without forcing a modelling method."**

### 2.3 Positioning statement (draft)

> **FlowForge is the system-design whiteboard that checks your architecture.** Draw or import from Terraform, Kubernetes or Compose. FlowForge then flags cycles and rule violations, shows what breaks when a component fails, and estimates monthly cost. Free in your browser; $7 for cloud sync, sharing and analysis.

### 2.4 Ideal customers, ranked by how likely they are to pay

| # | Segment | Pain | Pays for | Price sensitivity | Where to find them |
|---|---|---|---|---|---|
| 1 | **Engineers preparing for system-design interviews** (very large in India and globally) | Practising designs and explaining trade-offs | What-if, story/presentation mode, templates, a cloud library | High, so offer India pricing and annual plans | YouTube, LeetCode/Reddit communities, LinkedIn |
| 2 | **Startups and small engineering teams** (3–20 engineers) | Architecture docs go stale; onboarding | Team plan, IaC import, version history, sharing | Medium | Show HN, Product Hunt, DevOps communities |
| 3 | **Solution architects and consultants** | Polished client deliverables | HTML report, PDF, cost estimates, branding | Low (bills the client) | LinkedIn, AWS/Azure partner communities |
| 4 | **Teachers, bootcamps and universities** | Teaching distributed systems | Presentation, 3D view, voting, workshop timer | High, so give an education discount | Direct outreach |
| 5 | **Platform/SRE teams** | Enforcing standards | Health rules, lint, (future) CI checks | Low | Later, with SSO and enterprise features |

### 2.5 Weaknesses to fix or accept

| Gap | Effect on sales | Suggested response |
|---|---|---|
| No AI "generate diagram from text" | Eraser and Miro advertise it heavily | Later: a Pro feature that uses an LLM API, which needs usage-based cost control |
| No SSO/SAML, audit export or SOC 2 | Blocks larger companies | Ignore until a customer asks; then sell an Enterprise plan with a high price |
| No integrations (Confluence, Notion, Jira, Slack, GitHub) | Teams want diagrams where they work | A read-only embed URL and a GitHub Action that runs lint would be strong, cheap differentiators |
| Unknown brand, solo support | Trust | Public changelog, status page, fast email support, a generous export policy (no lock-in) |
| Local mode gives a lot away for free | Fewer upgrades | Intentional. Make cloud and collaboration the reason to pay. |

**How to confirm which selling point is real:** don't guess, measure it (§10). The hypothesis to test is *"teams upgrade for sharing and history; individuals upgrade for analysis and the cloud library."*

---

## 3. Pricing and packaging

### 3.1 Proposed plans

| | **Free** | **Pro** | **Team** | **Enterprise / Self-host** |
|---|---|---|---|---|
| Price (global) | $0 | **$7/mo or $60/yr** | **$10 per editor/mo** or $96/yr | From ~$2,000/yr, quoted |
| Price (India) | ₹0 | **₹299/mo or ₹2,999/yr** | **₹449 per editor/mo** | Quoted |
| Browser sheets (local) | Unlimited | Unlimited | Unlimited | Unlimited |
| Cloud sheets | 3 | Unlimited | Unlimited | Unlimited |
| Share with people (roles) | View-only, 2 people | Unlimited | Unlimited + team templates | + SSO |
| Version history | 7 days | 1 year | Unlimited | Unlimited |
| Analysis (lint, rules, what-if, cost) | Lint only | ✅ | ✅ | ✅ |
| IaC / code import | Docker Compose, Mermaid | All | All | All |
| Exports | PNG/SVG, with a small watermark on the HTML report | All, no watermark | All | All |
| Viewers / commenters | Free | Free | **Free (unlimited)** | Free |
| Support | Community | Email | Priority email | SLA |

**Design rules:**
- **Charge editors, never viewers.** It is a selling point against Miro and Lucidchart, and viewers spread the product.
- Put **sharing and history** in the paid tier. Those run on the server, so they can actually be enforced.
- **Keep India annual plans ≤ ₹15,000.** RBI e-mandate rules require customer authentication (AFA) on every recurring debit above ₹15,000 (§8.5), which hurts renewals.
- **Students and teachers:** Pro free with an `.edu` / `.ac.in` email. It costs almost nothing and creates future buyers.
- **Never delete data on downgrade.** Sheets over the limit become read-only.
- Try a **14-day Pro trial with no card**, and measure whether it converts better than the free tier alone.

### 3.2 Regional (PPP) pricing

Indian, South-East Asian and Latin American buyers convert better at local prices. Two ways:
1. **Separate price lists by currency.** INR is charged through Razorpay or Dodo; USD/EUR through the MoR. This is the simplest option.
2. **Automatic purchasing-power discounts** by country. Some MoRs support this, or you can offer a discount code by country. Watch for VPN abuse; the card's country is a reasonable check.

### 3.3 Other revenue streams

| Stream | Effort | Notes |
|---|---|---|
| **Self-host / on-prem licence** (annual) | Medium | The Node + SQLite server already exists (`apps/server`). Companies that cannot use cloud tools pay well for this. Invoice by wire and collect via Skydo/Briskpe (§5). |
| **Template packs** (AWS reference architectures, interview packs) | Low | One-time purchase. Good SEO content too. |
| **Lifetime deals** (e.g. on AppSumo) | Low | Fast cash and users, but the marketplace keeps a large share and lifetime users don't pay again. Use once at most, early. |
| **GitHub Sponsors / "Buy me a coffee"** | Very low | Small but free, and suits open-source goodwill |
| **Consulting / architecture reviews** using FlowForge | Your time | Funds development early; not scalable |
| **Sponsored templates** from cloud or database vendors | Medium | Only once you have traffic |

---

## 4. Payment basics: merchant of record vs. payment gateway

This is the single most important decision.

| | **Merchant of Record (MoR)**: Paddle, Dodo, Creem, Polar, Gumroad, FastSpring | **Payment gateway**: Razorpay, Stripe, Cashfree, PayU, CCAvenue |
|---|---|---|
| Who sells to the customer, legally | **The MoR.** It resells your software. | **You.** |
| VAT/GST/sales tax in 100+ countries | **The MoR calculates, collects, files and pays it** | **You** must register and file in every country where you owe it (§9) |
| Invoices, refunds, chargebacks, fraud | Handled by the MoR | Mostly yours |
| Fee | Higher: ~4–6% + ~$0.40–0.50 | Lower: ~2–3.7% |
| Who your Indian books show as the customer | One foreign (or Indian) company: the MoR | Thousands of individual customers |
| Can you start as an individual without GST? | Usually yes (check each one's KYC) | **Razorpay: individuals cannot take international cards** (only PayPal or bank transfer). Stripe: invite-only. |

**Rule of thumb for a solo founder:** start with a MoR. The extra ~2–3% is far cheaper than VAT registrations in the EU, UK and elsewhere plus an accountant to file them. Revisit at roughly **$20–30k MRR**.

---

## 5. Every payment platform compared

Fees exclude GST. Indian processors add **18% GST on their fee**. Figures are from official pages on 28 Dec 2026 unless marked *3rd-party* or *unverified*.

### 5.1 Merchants of Record (global selling)

| Platform | Accepts an India-based seller? | Fee | Payout to India | FIRA (export proof) | UPI / INR | Verdict |
|---|---|---|---|---|---|---|
| **Dodo Payments** | Yes (India-focused; asks for PAN for FIRA) | **4% + 40¢**; INR card/UPI 4% + 15¢; **+1.5% international**; **+0.5% subscriptions**; +3% PayPal/BNPL | Paid twice a month to an Indian bank in INR or USD. Minimum $100 (can be $50). **$5 fee on payouts under $1,000.** | **Issued (needs PAN)** | **UPI, UPI AutoPay and RBI card mandates supported** | ⭐ **Best India fit.** Before signing, check its licence/partner bank and which legal entity contracts with you (*not documented*). |
| **Paddle** | Yes (India not on the unsupported list, *3rd-party reading*) | **5% + $0.50** (products under $10 need custom pricing) | Monthly by wire or Payoneer; **$15 SWIFT fee likely for India**; $100 minimum | From your bank on the SWIFT credit (*unverified*) | No INR payouts (*3rd-party*) | ⭐ **Safest, most established.** Bundles free ProfitWell Metrics. |
| **Creem** | Yes (India listed) | **3.9% + 40¢**; "no international card fees" | Bank transfer on the 1st and 15th; **fee is the greater of $7 or 1%**; $50 minimum | Not documented | — | Cheapest headline rate. Payout fee hurts at low volume. Verify India payouts and FIRA first. |
| **Polar.sh** | Yes (India listed for Stripe Connect Express payouts); individual eligibility *unverified* | Starter **5% + 50¢**; plans from $20/mo lower it to 3.8% + 40¢; **+1.5% international cards** | $2 per month with payouts + 0.25% + $0.25 per payout | Not documented | — | Developer-friendly. **$15 per dispute.** |
| **FastSpring** | Yes (quote-based) | No public rates (≈5.9% + $0.95 or 8.9%, *3rd-party*) | — | — | — | For larger software sellers |
| **Gumroad** | Yes | **10% + $0.50** | INR to an Indian bank, $100 minimum (*3rd-party*) | — | — | Too expensive for SaaS seats |
| **Lemon Squeezy** | **No: closed to sign-ups, shuts 31 Mar 2027** | — | — | — | — | ❌ Do not use |
| **Stripe Managed Payments** | **No: India not eligible** | +3.5% | — | — | — | ❌ Only with a foreign company |

### 5.2 Indian payment gateways (you are the merchant)

| Platform | Who can sign up | Domestic fee | International card fee | Subscriptions | UPI AutoPay | FIRA | Verdict |
|---|---|---|---|---|---|---|---|
| **Razorpay** | Registered businesses with a website get international cards. **Individuals: only PayPal or international bank transfer.** Holds a PA-CB licence (Dec 2025). | 2% (corporate cards 2.15%) | **Up to 3%** | ✅ (+0.9% on cards); international subscriptions supported | ✅ | Bank issues the e-FIRA; Razorpay provides records | ⭐ **Best for Indian customers** once you have GST |
| **Cashfree** | Businesses (PA-CB authorised, No. 266/2025) | 1.95% | **2.99%** (Visa/MC) | ✅ | ✅ **₹7.5 per mandate + ₹5 per debit (<₹1k)** | **e-FIRA within 24h** (Global Collections) | Strong alternative; cheap UPI AutoPay |
| **Stripe India** | **Invite-only** since May 2024; video KYC since Jan 2026; exports need a registered business | 2% | 3% + Billing 0.7% | ✅ | Not listed | Bank payment advice per payout | Excellent if you get an invite |
| **PayU** | Yes | 2% | 3% | Subscription suite (price by quote) | Quote | Not documented | Fine for domestic; confirm international |
| **CCAvenue** | Yes | 2% | 3% (multi-currency 3.5%) + ₹1,200/yr | Card mandates ₹15 each | On request | Not stated | Older; no advantage |
| **Instamojo** | Yes, including individuals | 2% + ₹3 | On request | No | No | INR only | ❌ Not for global SaaS |

### 5.3 Receiving international bank transfers (B2B invoices, self-host licences)

| Service | Fee | FX markup | FIRA | Use for |
|---|---|---|---|---|
| **Briskpe** (PA-CB) | **$16** (≤$2k), $25 ($2k–10k), 0.25% (>$10k) + GST | 0% | Free e-FIRA | Annual enterprise invoices |
| **Skydo** (PA-CB) | **$19** (≤$2k), $29 ($2k–10k), 0.3% (>$10k) + GST | 0% | Free FIRA | Same |
| **Wise Business** | About $2 per transfer, including the e-FIRC; conversion fee ~1.5–1.7% (*3rd-party*) | Small | e-FIRC by email | Smaller transfers |
| **Payoneer** | Withdrawal/conversion 1–4%; $29.95 annual fee if receipts are under $6k (*from search snippets*) | Yes | Free FIRA | Receiving Paddle payouts |
| **PayPal** | **4.4% + $0.30**, plus a **3–4% conversion spread** | Yes | FIRC available | ❌ Last resort. **No domestic Indian payments at all.** |

---

## 6. What each one actually costs you (worked examples)

### 6.1 A $10/month subscription paid by card

These are illustrative calculations from the published rates above. GST on Indian processors' fees is included. Payout fees are spread over a month of volume and shown separately.

| Route | Fee per $10 (US customer) | Fee per $10 (EU customer) | You keep | Payout cost | Who handles foreign tax |
|---|---|---|---|---|---|
| **Creem** (MoR) | $0.79 | $0.79 | **~92%** | Greater of $7 or 1% per payout | MoR ✅ |
| **Dodo** (MoR) | $0.85 (4% + 0.5% + 40¢) | $1.00 (+1.5% international) | **~90–91.5%** | $5 if under $1k | MoR ✅ |
| **Paddle** (MoR) | $1.00 | $1.00 | **~90%** | ~$15 SWIFT per monthly payout (likely) | MoR ✅ |
| **Polar Starter** (MoR) | $1.00 | $1.15 | **~88.5–90%** | $2/mo + 0.25% + $0.25 | MoR ✅ |
| PayPal | ≈ $1.02 (4.4% + 30¢ + ~3% FX) | ≈ $1.02 | ~90% | — | **You** ❌ |
| **Razorpay** (gateway) | ≈ $0.46 (3% + 0.9% + GST) | ≈ $0.46 | ~95% | — | **You** ❌ |
| **Stripe India** (gateway, invite) | ≈ $0.44 (3% + 0.7% + GST) | ≈ $0.44 | ~95.5% | — | **You** ❌ |

**What this shows:** a gateway saves about **5 percentage points**. At $5k MRR that is about $250/month. That is less than the cost of registering and filing VAT in the EU and UK and tracking US sales tax. **A MoR wins until you are much larger.**

**Payout fee trap:** at $300/month revenue, Creem's minimum $7 per payout (twice a month) takes ~4.7%, so it becomes more expensive than Dodo. Payout fees matter while you are small.

### 6.2 A ₹299/month Indian subscription via UPI AutoPay

| Route | Approx. fee per charge | Notes |
|---|---|---|
| **Cashfree** UPI AutoPay | **₹5 per debit** (+ ₹7.5 once per mandate) + GST ≈ **₹6** | Check whether a percentage fee also applies |
| **Razorpay** | 2% ≈ ₹6 + GST ≈ **₹7**, plus e-mandate charges (by quote) | Needs GST and a business account |
| **Dodo** (MoR) | 4% + 0.5% + 15¢ ≈ ₹13.5 + ~₹13 ≈ **₹26** (at ~₹88/$, *assumption*) | No GST registration needed to start. Dodo handles the GST on the sale. |

**Conclusion:** Dodo can serve India from day one. Once Indian revenue is meaningful, move Indian customers to **Razorpay or Cashfree** to cut fees by about 75%.

---

## 7. Recommended setup, stage by stage

```
Stage 0: Validate           Stage 1: Formalise              Stage 2: Optimise
(₹0 – ~₹5 lakh/yr)          (~₹5 – 20 lakh/yr)              (> ₹20 lakh/yr or $20k+ MRR)
──────────────────────      ──────────────────────────      ─────────────────────────────
One MoR for everyone        MoR for international           MoR (or Stripe if invited +
(Dodo, or Paddle)           + Razorpay/Cashfree for India   tax engine) for international
                            + Skydo/Briskpe for invoices    + Indian gateway for India
Individual / sole prop      Sole prop + GST + LUT           Consider LLP / Pvt Ltd
PAN, savings→current a/c    Current account, Udyam          CA on retainer
```

### Choosing your first MoR

Use this checklist. Pick **Dodo** if items 1–3 check out, otherwise pick **Paddle**.

1. **Which legal entity contracts with you?** A **foreign** MoR entity makes your payouts a clean **export of services** (zero-rated GST with an LUT). An **Indian** entity may make it a domestic B2B sale with 18% GST. Ask Dodo in writing.
2. **Licence and partner bank:** confirm Dodo's RBI PA-CB status or its partner. It is not documented publicly.
3. **FIRA for every payout:** Dodo documents this; Paddle relies on your bank's SWIFT advice.
4. **Product approval:** both review your website. You need pricing, terms, privacy, refund and contact pages (§12).
5. **Exit plan:** whichever you choose, keep the billing code behind a **small adapter** so you can switch in days. The Lemon Squeezy shutdown shows why.

### Why not just Stripe?

Stripe India is **invite-only**, and its MoR product (**Managed Payments**) **does not accept India-based businesses**. If you get an invite later, Stripe is an excellent *gateway* for Indian and international cards, but you would then owe foreign taxes yourself (§9).

### Why not a US company (Stripe Atlas)?

It opens Stripe US and Managed Payments. But for an Indian resident it is **Overseas Direct Investment under FEMA 2022**:
- the investment comes under the **LRS cap of USD 250k a year**;
- you need a **UIN** and must file **Form ODI Part I**;
- an **Annual Performance Report** is due every year;
- you **cannot set up step-down subsidiaries**;
- you add **Schedule FA disclosure** and a risk that the company counts as **tax-resident in India (POEM)**;
- you pay US filing costs.

**Not worth it at this stage.** Revisit only if raising money from US investors.

---

## 8. India: legal, tax and banking checklist

### 8.1 Business structure

| Stage | Structure | What you need |
|---|---|---|
| Start | **Individual / sole proprietorship** (no registration of its own) | PAN, Aadhaar, bank account |
| Before using Razorpay/Stripe for international cards | **Sole proprietorship with proof** | **Current account** in the business name. Proof is commonly a **GST certificate** and/or **Udyam (MSME) registration**. |
| Investors, co-founders or liability protection | **LLP or Private Limited** | Note: s.58 presumptive tax is **not** available to LLPs (§8.4) |

**IEC (Import Export Code):** optional for software services unless you take Amex via Stripe or claim foreign trade policy benefits. It is free and quick, so getting one does no harm.

### 8.2 GST

| Topic | Rule | What to do |
|---|---|---|
| **Sales to foreign customers or a foreign MoR** | **Export of services**, zero-rated, if all five IGST s.2(6) conditions hold: supplier in India, recipient abroad, place of supply abroad, **paid in convertible foreign exchange** (or INR where RBI permits), and not two branches of the same person | Keep the FIRA for every receipt |
| **LUT** (Letter of Undertaking) | File **Form GST RFD-11** online **every financial year, before exporting**. Then you export **without paying IGST**. | Do this the day you get GSTIN, and again every April |
| **Registration threshold** | ₹20 lakh aggregate turnover for services (₹10 lakh in special-category states). **Exports count towards it.** | Practitioners mostly say register anyway. Whether exporters below ₹20 lakh can skip registration is **disputed**, and gateways often want a GSTIN. |
| **Sales to Indian customers** (through your own gateway) | **18% GST** (unchanged by the Sep 2025 rationalisation) | Show prices including GST, or add it, and issue GST invoices. SAC 998314/998315 is inconsistent across sources, so ask your CA. |
| **Indian customers through a foreign MoR** | The MoR is the seller and handles Indian GST as an online services supplier | Nothing extra for you |
| **Proceeds must arrive in time** | Realise export proceeds within the FEMA time limit (commonly cited as **1 year**) | MoR payouts are monthly or fortnightly, so this is not a problem |

### 8.3 RBI / FEMA (getting foreign money in correctly)

| Item | What it means for you |
|---|---|
| **e-FIRA** (successor to the paper FIRC) | Proof that a receipt was an export. Your bank, or a PA-CB such as Skydo, Briskpe, Cashfree or Dodo, provides it per payment. **Keep every one.** Needed for GST zero-rating and income-tax records. |
| **Purpose code** | **P0807 (off-site software exports)** is the most common recommendation for SaaS. P0802 (software consultancy/implementation) suits services work. Sources disagree, so **confirm with your bank** and then use it consistently. Stripe allows one code per account. |
| **EDF replaces SOFTEX (from 1 Oct 2026)** | Service exports are now declared on the **Export Declaration Form** through your bank. Sources disagree on whether it is monthly, so **ask your bank's forex desk** how they want it. |
| **PA-CB framework** (RBI Master Direction on Payment Aggregators, 15 Sep 2025, updated 11 Nov 2026) | Cross-border processors must be RBI-authorised. Limit: **₹25 lakh per transaction**. Simplified merchant KYC applies up to ₹40 lakh turnover or ₹5 lakh of exports. New merchants since 1 Jan 2026 face stricter KYC, including video KYC at Stripe. |
| **Using an unregulated route** (e.g. a friend's foreign account) | ❌ A FEMA violation. Always receive into your own Indian account through a regulated channel. |

### 8.4 Income tax (the new Act)

- The **Income-tax Act 2025 has been in force since 1 April 2026** and replaces the 1961 Act. Old ss.44AD and 44ADA are now **s.58**.
- **Business presumptive scheme (old 44AD):**
  - deemed profit **6% of digital receipts** (8% of other receipts);
  - turnover limit **₹2 crore, or ₹3 crore if cash receipts are ≤ 5%**;
  - open to individuals, HUFs and firms, **not LLPs**.
- **Profession presumptive scheme (old 44ADA):**
  - deemed profit **50%**;
  - receipts limit **₹50 lakh, or ₹75 lakh with ≤ 5% cash** (*secondary sources*).
- **Which applies to SaaS?** Selling a software *product* is usually treated as a **business**, so the **6%** scheme is likely. That is a large difference, so **confirm with a CA.**
- Pay **advance tax** quarterly. Payouts arrive without TDS from foreign MoRs.
- **Equalisation levy:** both are gone (2% abolished from 1 Aug 2024; 6% from 1 Apr 2025). Nothing to do.

### 8.5 Recurring payments from Indian customers (RBI e-mandate rules, 2026 framework)

- Recurring debits **up to ₹15,000 need no extra authentication (AFA)**. The first debit, and any change or cancellation, does.
- A **pre-debit notification at least 24 hours before** each charge is mandatory. The gateway sends it, but your billing flow must allow for it.
- Charges **above ₹15,000**, such as a large annual Team plan, need the customer to approve **every renewal**, so expect failures. Keep individual annual plans under ₹15,000 and invoice large teams.
- UPI AutoPay follows the same tiers. Cashfree notes that **new UPI mandates via UPI Collect stopped on 28 Feb 2026** (intent flow only). Your gateway's checkout handles this, but use their hosted checkout.

### 8.6 Compliance calendar (once registered)

| When | Task |
|---|---|
| Every April (before the first export of the year) | File the **LUT (RFD-11)** |
| Monthly / quarterly | **GSTR-1 and GSTR-3B** (QRMP scheme if turnover ≤ ₹5 crore). Report exports as zero-rated. |
| Per receipt | Download and file the **e-FIRA**; match it to invoices |
| As your bank requires | **EDF** declarations |
| 15 Jun / 15 Sep / 15 Dec / 15 Mar | **Advance tax** |
| By the ITR due date | Income-tax return; s.58 if eligible |

---

## 9. Selling to other countries: tax you must not ignore

**This section matters only if you use a gateway (Razorpay or Stripe) for foreign customers.** With a MoR, the MoR handles all of it.

General rules, which you must **verify before relying on a gateway**:

| Region | Rule for a foreign seller of digital services to **consumers** |
|---|---|
| **EU** | VAT is due from the **first sale** at the customer's country rate (~17–27%). Register in one EU country under **OSS (non-Union scheme)** and file quarterly. |
| **UK** | VAT is due from the first sale to UK consumers; register with HMRC |
| **USA** | Sales tax by state once you pass each state's **economic nexus** threshold (often $100k in sales). Many states tax SaaS. |
| **Australia, NZ, Singapore, Japan, Canada, Norway, Switzerland, …** | Each has a registration regime for foreign digital sellers, with its own thresholds |
| **B2B** (customer has a VAT number) | Usually reverse charge: the customer accounts for the VAT. You must still validate and record the VAT ID. |

Taking on this compliance alone is the main reason **a MoR is recommended first**.

---

## 10. Monitoring: measuring what actually sells

### 10.1 Recommended free stack

| Need | Tool | Free tier | Why |
|---|---|---|---|
| Website traffic, referrers | **Cloudflare Web Analytics** | Free, cookieless | You already host on Cloudflare; no consent banner needed |
| **Product analytics**: feature usage, funnels, retention, session replay, surveys, feature flags | **PostHog** | **1M events, 5k replays, 1.5k survey responses per month** | Answers "which feature sells". Feature flags let you test prices and paywalls. |
| Revenue metrics (MRR, churn, LTV) | **ChartMogul** (free to **$10k MRR**) or **ProfitWell Metrics** (free with Paddle) | Free | Connects to your billing provider |
| Self-hosted alternative | **Umami** (MIT; cloud Hobby 100k events/mo) or **Plausible CE** | Free | If you want analytics data to stay on your own servers |
| Errors | PostHog error tracking (100k exceptions/mo) | Free | Bugs that block payment are lost revenue |

**Privacy rules for FlowForge:**
- **never send diagram content, sheet names or emails** to analytics; send counts and feature names only;
- respect India's **DPDP Act 2023** and GDPR for EU users: say what you collect in the privacy policy, and prefer cookieless or consent-gated tracking;
- let users opt out.

### 10.2 Events to track (mapped to FlowForge features)

| Event | Properties (no content!) | Answers |
|---|---|---|
| `signed_up` | method (email/google), source/UTM, country | Which channel brings users |
| `sheet_created` | template used, mode (local/cloud) | Which templates attract people |
| `nodes_added` (batched) | count, shape types | Depth of use |
| `import_used` | format (terraform, k8s, compose, mermaid, drawio…) | **Is code import a selling point?** |
| `analysis_used` | type (lint, health_rule, what_if, cost, what_reaches) | **Is analysis a selling point?** |
| `export_used` | format (png, pdf, html_report, webm, mermaid…) | Consultant/deliverable demand |
| `presentation_started` / `view_3d_opened` | — | Education and interview-prep demand |
| `sheet_shared` | role, invitee has account (bool) | Viral loop, team demand |
| `collaborator_joined` | — | Team activation |
| `paywall_shown` | feature that triggered it | **Which limit pushes upgrades** |
| `checkout_started` / `subscription_started` | plan, interval, currency, country | Conversion |
| `subscription_cancelled` | plan, tenure, **reason** (survey) | Churn causes |

### 10.3 Key metrics and targets

| Metric | Definition | Early target (rule of thumb) |
|---|---|---|
| **Activation rate** | % of sign-ups who, within 7 days, create a sheet with ≥ 5 nodes **and** share, export or use an analysis | 25–40% |
| Free → paid conversion | % of active free users who pay within 60 days | 2–5% (freemium) |
| Trial → paid (if trialing) | % of trials that convert | 15–25% |
| **Monthly logo churn** | Customers lost ÷ customers at the start of the month | < 5% (individuals), < 2% (teams) |
| MRR, ARPU | Monthly recurring revenue; average revenue per paying account | Track the trend |
| LTV | ARPU × gross margin ÷ monthly churn | ≥ 3 × CAC |
| CAC | Marketing spend ÷ new paying customers | Near 0 at first (organic) |
| **PMF survey** | "How would you feel if you could no longer use FlowForge?" → % answering "very disappointed" | **≥ 40%** is the common product-market-fit benchmark |

### 10.4 How to find the real selling point (method)

1. **Compare features against retention.** In PostHog, build cohorts: "used analysis in week 1" vs "did not". Compare 30-day retention and conversion. The feature with the biggest gap is your selling point.
2. **Record upgrade triggers.** Log which `paywall_shown` came just before each `subscription_started`.
3. **Ask one question at checkout:** *"What made you upgrade today?"* (multiple choice + other).
4. **Ask a cancellation survey** with fixed reasons: too expensive, missing feature (which?), switched tool (which?), no longer needed.
5. **Run the PMF survey** above with active users each quarter. Also ask *"What is the main benefit you get?"* and quote the answers on the landing page.
6. **Analyse by source:** users from "system design interview" content vs "Terraform diagram" content may value different features. Build a landing page per segment.
7. **Talk to 5 paying users each month** for 20 minutes. It costs nothing and is the highest-signal research you can do.

### 10.5 One dashboard to review every week

- **Acquisition:** visitors → sign-ups by source.
- **Activation:** % activated; median time to first share or export.
- **Feature adoption:** % of weekly actives using analysis, import, export, presentation, sharing.
- **Revenue:** new MRR, churned MRR, net MRR, paying accounts by plan and country, INR vs USD split.
- **Top 3 cancellation reasons**, plus the 3 most-requested missing features.

---

## 11. Getting customers: free and paid channels

| Channel | Cost | Fit | Tactic |
|---|---|---|---|
| **SEO with template pages** ("AWS 3-tier architecture diagram", "URL shortener system design", "Kubernetes diagram from YAML") | Free | ⭐⭐⭐ | One public, editable template page per query; the app is the content |
| **System-design interview content** (YouTube, LinkedIn, blog) | Free (time) | ⭐⭐⭐ (especially India) | Solve classic designs *in* FlowForge using what-if and presentation mode; link "open this design" |
| **Show HN / Product Hunt / Reddit** (r/devops, r/softwarearchitecture, r/sysadmin) | Free | ⭐⭐ | Launch the "checks your architecture" angle, not "another whiteboard" |
| **"Import from Terraform/K8s/draw.io/Excalidraw" guides** | Free | ⭐⭐ | Pages that catch people leaving other tools |
| **GitHub Action / CLI that runs architecture lint** (future) | Free | ⭐⭐⭐ | Puts FlowForge into engineering workflows; builds team leads |
| **Education programme** | Free | ⭐⭐ | Free Pro for teachers; students become paying engineers |
| Newsletter sponsorships (DevOps, system design) | $200–2,000 per issue | ⭐⭐ | Only after you know conversion rates |
| Google Ads (high-intent keywords) | Paid | ⭐ | Expensive keywords; test small |
| LinkedIn Ads | Paid, high CPC | ⭐ | Team plan only |
| Lifetime deal marketplace | Revenue share | ⭐ | One-off early-cash option (§3.3) |

---

## 12. What the product needs before charging (engineering outline)

**No code was changed for this document.** These are the pieces needed later.

1. **Legal pages** (gateways and MoRs review them before approval): Pricing, Terms of Service, Privacy Policy (DPDP + GDPR), Refund/Cancellation policy, Contact (email and address), and often Shipping/Delivery ("digital, instant").
2. **Data model:** a D1 migration with a `subscriptions` table (`user_id`, `provider`, `provider_customer_id`, `provider_subscription_id`, `plan`, `status`, `current_period_end`, `seats`) and a team/workspace concept for the Team plan.
3. **Webhook endpoint** in the Worker (e.g. `POST /api/billing/webhook`). Verify the provider's signature, make it idempotent (store event ids), and update the subscription status.
4. **Billing adapter:** one interface (`createCheckout`, `openCustomerPortal`, `parseWebhook`) with one implementation per provider (Dodo, Paddle, Razorpay). Switching providers then means writing a new adapter, not a rewrite.
5. **Entitlements are checked on the server.** Enforce limits in backend routes: sheet creation in `routes/boards.ts`, adding members in `routes/members.ts`, version-history retention. Anything enforced only in the browser can be bypassed. That is why local mode stays free and the paid value lives in cloud features.
6. **Downgrade behaviour:** data over the limit becomes read-only, never deleted. Add a grace period of ~7 days for failed renewals.
7. **Checkout UX:** use the provider's hosted checkout and customer portal (cards, UPI, invoices, tax), and show local currency.
8. **Instrumentation** (§10.2) shipped together with the paywall, so you learn from day one.

---

## 13. Risks

| Risk | Mitigation |
|---|---|
| **A payment provider shuts down or changes terms** (as Lemon Squeezy did) | Billing adapter (§12.4); export customer and subscription data regularly; keep a second provider approved |
| **Account frozen during review** | Complete website and legal pages before applying; describe the product accurately; avoid sudden volume spikes after a launch |
| **Chargebacks** | Clear billing descriptor, easy cancellation, refund on request within 14 days. Polar charges $15 per dispute. |
| **FEMA/GST mistakes** | Regulated channels only; e-FIRA per receipt; LUT every April; a CA from the first rupee |
| **Generous free tier, few upgrades** | Measure paywall triggers (§10.4); tighten cloud limits, not local features |
| **Competitors add architecture analysis** | Move fast on integrations (GitHub Action, embeds) and a library of templates |
| **Solo-founder bus factor** for paying teams | Status page, documented backup and restore, data export on every plan |

---

## 14. Roadmap

| Weeks | Milestones |
|---|---|
| **1–2** | Legal pages; add PostHog + Cloudflare Web Analytics with the event list from §10.2; run the PMF survey on current users; finalise prices |
| **3–4** | Apply to **Dodo** (and Paddle as backup) with the checklist from §7; open a current account; register GST and file the LUT (CA) |
| **5–8** | Build subscriptions, webhook, entitlements and paywall (§12); launch **Pro**; India pricing through the same MoR |
| **9–12** | Launch: Show HN, Product Hunt, interview-content series; weekly dashboard review |
| **Months 4–6** | **Team plan** (workspaces, seats); add **Razorpay/Cashfree** for Indian customers; cancellation survey; first self-host licence offer |
| **Months 6–12** | GitHub Action for lint; embeds; education programme; review MoR vs gateway at ~$20–30k MRR; consider LLP/Pvt Ltd with your CA |

---

## 15. Sources

All fetched on 28 Dec 2026. Fees and rules change, so re-check before signing up.

**Payment platforms:**
- stripe.com/in/pricing
- support.stripe.com/questions/stripe-accounts-are-invite-only-in-india
- support.stripe.com/questions/video-kyc-for-india-onboarding
- docs.stripe.com/india-exports
- docs.stripe.com/payments/managed-payments/eligibility
- razorpay.com/pricing
- razorpay.com/docs/payments/international-payments
- razorpay.com/docs/payments/subscriptions
- razorpay.com/blog/e-fira
- cashfree.com/payment-gateway-charges
- cashfree.com/docs/payments/subscription/upi-autopay
- payu.in/pricing
- instamojo.com/pricing
- paddle.com/pricing
- paddle.com/help/manage/get-paid/when-and-how-do-i-get-paid
- lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy
- dodopayments.com/pricing
- docs.dodopayments.com/features/payouts/payout-structure
- docs.dodopayments.com/features/payment-methods/india
- polar.sh/resources/pricing
- polar.sh/docs/merchant-of-record/supported-countries
- creem.io/pricing
- docs.creem.io/merchant-of-record/finance/payouts
- gumroad.com/pricing
- pep.paypal.com/in/webapps/mpp/merchant-fees
- wise.com/in/business
- skydo.com/pricing
- briskpe.com/pricing

**India regulation and tax:**
- RBI Master Direction on Payment Aggregators (rbi.org.in, id=12896)
- RBI Master Direction on Overseas Investment (id=12710)
- CBIC IGST Act s.13 and Circular 202/14/2023
- GST Council FAQ (Sep 2025)
- incometaxindia.gov.in, section 58 (Income-tax Act 2025)
- EY tax alert on the Export Declaration Form (2026)
- Razorpay blog: export of services under GST; FEMA ODI guide

**Competitors and analytics:**
- miro.com/pricing
- plus.excalidraw.com/pricing
- whimsical.com/pricing
- eraser.io/pricing
- icepanel.io/pricing
- tldraw.dev/pricing
- pricingsaas.com (Lucidchart)
- posthog.com/pricing
- umami.is/pricing
- plausible.io
- cloudflare.com/web-analytics
- chartmogul.com/pricing
- baremetrics.com/pricing
- paddle.com/profitwell-metrics

### Unverified or recently changed (double-check these)

- **Dodo:** RBI licence/partner and contracting entity; payout-fee wording conflicts between its pages.
- **Paddle:** the $15 SWIFT fee for India and the absence of INR payouts (*3rd-party*).
- **Creem / Polar:** FIRA and India payouts in practice; whether individuals can onboard to Polar.
- **Payoneer, Gumroad India payouts, FastSpring, Lucidchart prices:** third-party sources only.
- **PayPal India:** fee page last updated Mar 2024.
- **SaaS purpose code:** P0807 vs P0802.
- **GST:** whether exporters below ₹20 lakh may skip registration.
- **s.58:** profession limits, and whether SaaS counts as business or profession.
- **EDF:** filing frequency.
- **UPI AutoPay:** the ₹20k daily cap.
