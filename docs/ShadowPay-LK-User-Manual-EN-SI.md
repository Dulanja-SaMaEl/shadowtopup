# ShadowPay LK — Official User Manual (English & සිංහල)

**Partner Portal:** `https://www.shadowstorelk.com/ezcash-portal`  
**Support (WhatsApp):** `+94 76 560 4635` (Shadow Store LK)

---

## PART 1: ENGLISH USER MANUAL

### 1. What is ShadowPay LK?
**ShadowPay LK** is Shadow Store LK's automated 24/7 payment verification app and partner portal for **Dialog eZ Cash** and **All 19 Sri Lankan Online Banks** (BOC, Commercial Bank, Sampath, HNB, People's Bank, NDB, Seylan, NTB/FriMi, DFCC, PABC, Union Bank, NSB, Cargills, Amana, SCB, HSBC, Genie, mCash) — **with ZERO bank slip verification required**.

All synced payments are stored permanently in your private cloud database (they never expire after 2 hours) and can be verified via your Web Portal, Telegram Bot, or Website API.

#### Available Subscription Plans
- **eZ Cash Only:** Receive eZ Cash on your own SIM (via ShadowPay APK) **OR** on Shadow Store's shared eZ Cash number (no Android app required).
- **Bank Transfer Only:** Auto-verify all 19 Sri Lankan banks using Reference Code + Unique Sub-Amount.
- **Both (Full Gateway):** Dialog eZ Cash + All Sri Lankan Online Bank Transfers.

---

### 2. Download & Install ShadowPay LK (Android)
*(Skip this section if your plan is **eZ Cash Only on Shadow Store's shared number** — just log in directly to `/ezcash-portal`.)*

1. **Download the APK:** Open `https://www.shadowstorelk.com/ezcash-portal` in Chrome on your Android phone, log in with your Shadow Store account, and tap **Download APK** (or tap the direct APK download link sent by Admin).
2. **Allow Unknown Apps:** Tap the downloaded `ShadowPay-LK.apk`. If prompted, tap **Settings -> Allow from this source**, return, and tap **Install** (if Play Protect prompts, tap *More details -> Install anyway*).
3. **Sign In & Pair:** Open **ShadowPay LK** and log in with the **Shadow Store email & password** linked to your API profile.

---

### 3. Mandatory 4-Step 24/7 Setup Wizard (Inside App)
Tap the **24/7 Setup** tab at the bottom of the app and enable all 4 steps so Android never kills background syncing:

1. **Allow SMS Read & Receive** — Reads official Dialog eZ Cash & bank SMS credits instantly (personal phone numbers are automatically blocked).
2. **Enable Bank Notification Access** — Captures push alerts from BOC SmartPay, ComBank Digital, Sampath Vishwa, HNB Solo, FriMi & Genie.
3. **Ignore Battery Optimizations** — Keeps ShadowPay LK awake overnight during Android Doze mode.
4. **Lock in Recents & Autostart** — Open Android Recent Apps -> tap ShadowPay LK -> **Lock**. On Xiaomi / Vivo / Oppo / Huawei, enable **Autostart** and set Battery to **No Restrictions**.

Return to the **Monitor** tab and tap **START 24/7 SYNC SERVICE**.

---

### 4. Automated Bank Transfer Verification (No Slip Uploads!)
1. In `/ezcash-portal` under **Online Bank Transfers**, enter the customer's order amount (e.g., `1500`) and tap **Generate**.
2. ShadowPay generates a short Reference Code (e.g., **`SP48K92`**) and a unique exact amount (e.g., **`LKR 1,500.37`**).
3. Tap **Copy Transfer Instruction** and send it to your customer. Even if a bank SMS omits remarks, the unique cents (`.37`) auto-matches 100% accurately!
4. Click **Check Only** or **Verify & Claim** in your portal (or call `/api/v1/bank/verify` from your bot) — once claimed, it is permanently locked against reuse.

---

### 5. Web Partner Portal (`/ezcash-portal`)
- Automatically shows **Dialog eZ Cash**, **Online Bank Transfers**, or **Both** depending on your subscription plan.
- Live Android phone status banner (**Online/Offline**, **Battery %**, **Last Sync**, and **Download APK** button).
- Manual Verification (**Check Only** + **Verify & Claim**).
- Filter by Today, Yesterday, 7/30 Days, Custom Dates, Amount range, Search, and **Export CSV**.

---

### 6. Developer API Endpoints (`X-API-Key: ezk_live_YOUR_KEY`)
- **Verify eZ Cash RN:** `POST https://www.shadowstorelk.com/api/v1/ezcash/verify`  
  Body: `{"transaction_id":"20261230123456","expected_amount":500,"reference":"order_101"}`
- **Create Bank Reference Intent:** `POST https://www.shadowstorelk.com/api/v1/bank/intent`  
  Body: `{"amount":1500,"bank_hint":"BOC","reference":"order_101"}`
- **Verify Bank Transfer:** `POST https://www.shadowstorelk.com/api/v1/bank/verify`  
  Body: `{"reference_code":"SP48K92","exact_amount":1500.37,"reference":"order_101"}`

---

### 7. Security, Privacy & Troubleshooting
- **Anti-Spoofing:** SMS sent from personal mobile numbers (`+9477xxxxxxx` / `07xxxxxxxx`) are blocked automatically.
- **Balance Masking:** Your account balance is stripped on-device (`[BAL MASKED]`) before upload.
- **Offline Retry:** Alerts received while offline are queued locally in SQLite and synced automatically when internet returns. Use **Scan Missed SMS** or **Sync Queue Now** anytime.

---

## PART 2: සිංහල පරිශීලක මාර්ගෝපදේශය

### 1. ShadowPay LK යනු කුමක්ද?
**ShadowPay LK** යනු **Dialog eZ Cash** සහ **ශ්‍රී ලංකාවේ බැංකු 19ක Online Bank Transfer** (BOC, Commercial Bank, Sampath, HNB, People's Bank, NDB, Seylan, NTB/FriMi, DFCC, PABC, Union Bank, NSB, Cargills, Amana, SCB, HSBC, Genie, mCash) ගෙවීම් **Bank Slip නොමැතිව** ස්වයංක්‍රීයව තහවුරු කරගත හැකි Shadow Store LK පද්ධතියයි.

#### ලබාගත හැකි පැකේජ:
- **eZ Cash පමණක්:** ඔබගේ SIM අංකයට (ShadowPay App හරහා) හෝ Shadow Store අංකයට (App අවශ්‍ය නැත).
- **Bank Transfer පමණක්:** Reference Code + විශේෂිත ශත අගය හරහා ස්වයංක්‍රීය තහවුරු කිරීම.
- **දෙකම (Full Plan):** eZ Cash සහ සියලුම Online Bank Transfers.

### 2. Android App එක Download කර Install කරන ආකාරය
*(ඔබ Shadow Store eZ Cash අංකය පමණක් භාවිතා කරන්නේ නම් App එක Install කිරීම අවශ්‍ය නැත.)*

1. දුරකථනයේ Chrome හරහා `https://www.shadowstorelk.com/ezcash-portal` වෙත Login වී **Download APK** ඔබන්න (හෝ Admin එවූ Link එක භාවිතා කරන්න).
2. Download වූ `ShadowPay-LK.apk` ගොනුව ඔබා **Settings -> Allow from this source** සක්‍රීය කර **Install** කරන්න.
3. App එක විවෘත කර ඔබගේ **Shadow Store Email සහ Password** ඇතුළත් කර **SIGN IN & PAIR DEVICE** ඔබන්න.

### 3. පැය 24ම ක්‍රියා කිරීමට අත්‍යවශ්‍ය පියවර 4 (24/7 Setup)
App එකේ **24/7 Setup** ටැබ් එකට ගොස් පියවර 4ම සම්පූර්ණ කරන්න:
1. **SMS Permission** ලබාදෙන්න.
2. **Bank Notification Access** සක්‍රීය කරන්න (BOC SmartPay, ComBank, Vishwa, HNB, FriMi ආදිය සඳහා).
3. **Battery Optimization** ඉවත් කරන්න (*Unrestricted / No Restrictions*).
4. Recent Apps වල ShadowPay LK **Lock** කර Xiaomi/Vivo/Oppo දුරකථන වල **Autostart ON** කරන්න.

ඉන්පසු **Monitor** ටැබ් එකට ගොස් **START 24/7 SYNC SERVICE** ඔබන්න.

### 4. Bank Slip නොමැතිව Online Bank Transfer තහවුරු කරන ආකාරය
1. `/ezcash-portal` හි **Online Bank Transfers** ටැබ් එකේ ඇණවුම් මුදල (උදා: `1500`) ඇතුළත් කර **Generate** ඔබන්න.
2. ලැබෙන Reference Code එක (උදා: **`SP48K92`**) සහ නිවැරදි මුදල (උදා: **`LKR 1,500.37`**) **Copy Transfer Instruction** හරහා පාරිභෝගිකයාට යවන්න.
3. මුදල් ලැබුණු සැණින් **Check Only** හෝ **Verify & Claim** ඔබා ගෙවීම ස්ථිරව තහවුරු කර Lock කරගන්න.

### 5. ආරක්ෂාව සහ ගැටළු විසඳාගැනීම
- පුද්ගලික අංක වලින් එන ව්‍යාජ SMS ස්වයංක්‍රීයව අවහිර (Block) වේ.
- ඔබගේ බැංකු ගිණුම් ශේෂය (Available Balance) Server එකට යැවීමට පෙර දුරකථනය තුළදීම මකා දමයි (`[BAL MASKED]`).
- Internet නැති අවස්ථාවක එන SMS දුරකථනයේ ගබඩා වී Internet ලැබුණු සැණින් Sync වේ. අවශ්‍ය විට **Scan Missed SMS** ඔබන්න.
