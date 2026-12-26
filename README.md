# SP Travel Fleet Web App — starter project

This is a deployable starter, not a live hosted service.

## Included
- Customer booking form (Bengaluru + airport)
- Driver registration form
- Admin login (phone + password)
- Admin booking approval and driver assignment
- Commission calculation: 10% (₹100 per ₹1,000)
- UPI payment intent link using the supplied UPI ID
- Admin manually verifies commission payment before confirming a booking
- Driver cash/UPI balance collection marking

## Important before production
1. Verify that `naduvinakeriswagat-4@okicici` belongs to SP Travel and is the correct merchant/receiving account.
2. Set a strong admin password and change `SESSION_SECRET`.
3. Deploy behind HTTPS.
4. Configure automated UPI payment verification through a compliant payment provider if desired. A UPI intent/deep link alone does NOT prove payment.
5. Add privacy policy, terms, cancellation/refund policy, driver KYC and applicable commercial vehicle/permit/insurance checks.
6. Use a production database and backups. This starter uses SQLite.

## Run locally
Requires Node.js 20+.

```bash
npm install
cp .env.example .env
# Edit ADMIN_PHONE, ADMIN_PASSWORD, SESSION_SECRET as required
npm start
```
Open http://localhost:3000

Default admin phone is read from `.env`. Set a unique password before running.
