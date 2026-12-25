// Fake emulator fixtures for CallUp bots. No production data.
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createAuthUser, PASSWORD, ROOT, TODAY } from "./harness.mjs";

const firestore = await import(pathToFileURL(join(ROOT, "cloud/node_modules/firebase/firestore/dist/esm/index.esm.js")).href);
const { doc, setDoc, Timestamp } = firestore;

export const AU_COMPANY = "riverbend-civil";
export const US_COMPANY = "lonestar-civil";
export const LEGACY_COMPANY = "legacy-yard";

function trialEnd() {
  return Timestamp.fromDate(new Date(Date.now() + 14 * 86400000));
}

export async function seedCompany(env, spec) {
  const {
    companyId, region, taxRate, name, legalName, abn, address, addressParts,
    phone, email, ownerUid, ownerName, ownerEmail, staff = [], jobs = [], fleet = [],
  } = spec;
  await createAuthUser({ uid: ownerUid, email: ownerEmail, password: PASSWORD });
  for (const person of staff) {
    await createAuthUser({ uid: person.uid, email: person.email, password: PASSWORD });
  }
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    const company = {
      name, legalName, abn, signoff: name, logoUrl: "", address, phone: phone || "",
      email, accountsEmail: email, hubdocAddress: "",
      ownerUid, createdBy: ownerUid, status: "active", plan: "trial", origin: "signup",
      isTest: true, signedUpAt: Timestamp.now(), trialEndsAt: trialEnd(),
      staffCount: 1 + staff.length, jobCount: jobs.length, lastActivityAt: Timestamp.now(),
      billing: { provider: null, status: "not-configured", stripeCustomerId: null, stripeSubscriptionId: null },
      trades: ["earthworks"], trade: "earthworks",
    };
    if (region) company.region = region;
    if (taxRate != null) company.taxRate = taxRate;
    if (addressParts) company.addressParts = addressParts;
    await setDoc(doc(db, "companies", companyId), company);
    await setDoc(doc(db, "users", ownerUid), {
      name: ownerName, email: ownerEmail, role: "admin", companyId, tenantId: companyId,
      jobTitle: "Admin", jobTitleId: "earthworks:admin",
    });
    for (const person of staff) {
      await setDoc(doc(db, "users", person.uid), {
        name: person.name, email: person.email, role: person.role || "operator",
        companyId, tenantId: companyId, jobTitle: person.jobTitle || "Operator",
        jobTitleId: "earthworks:operator",
      });
    }
    for (const job of jobs) {
      const { id, money, ...data } = job;
      await setDoc(doc(db, "jobs", id), {
        companyId, tenantId: companyId, status: "Scheduled", time: "07:00", durationHrs: 3,
        assigned: [], assignedNames: [], log: [], notes: "", description: "", po: "",
        date: TODAY, type: "other", ...data,
      });
      if (money) {
        await setDoc(doc(db, "jobMoney", id), {
          jobId: id, companyId, tenantId: companyId, ...money,
        });
      }
    }
    for (const asset of fleet) {
      await setDoc(doc(db, "tenants", companyId, "fleet", asset.id), asset.data);
    }
  });
}

export async function seedAuCrewWorld(env) {
  await seedCompany(env, {
    companyId: AU_COMPANY,
    region: "AU",
    name: "Riverbend Civil",
    legalName: "Riverbend Civil Pty Ltd",
    abn: "51 824 753 556",
    address: "12 Yard Street, Brisbane QLD 4000",
    addressParts: { street: "12 Yard Street", suburb: "Brisbane", state: "QLD", postcode: "4000" },
    phone: "07 3000 1000",
    email: "office@riverbend.test",
    ownerUid: "au-owner",
    ownerName: "Alex Owner",
    ownerEmail: "owner@riverbend.test",
    staff: [
      { uid: "au-crew", name: "Sam Taylor", email: "sam@riverbend.test", role: "operator" },
    ],
    jobs: [
      {
        id: "au-job-today",
        client: "Sample Homes",
        address: "18 River Road, Brisbane QLD 4000",
        description: "Site clean and trim",
        date: TODAY,
        time: "07:00",
        durationHrs: 4,
        assigned: ["au-crew"],
        assignedNames: ["Sam Taylor"],
        notes: "Gate code on the board",
        money: { poAmount: 1450, poAmountBasis: "ex GST", invoiceAmount: 1450 },
      },
      {
        id: "au-job-open",
        client: "Example Builder",
        address: "4 Demo Court, Brisbane QLD 4000",
        description: "Spoil removal",
        date: TODAY,
        time: "13:00",
        durationHrs: 2,
        assigned: [],
        assignedNames: [],
      },
    ],
    fleet: [
      {
        id: "ex1",
        data: {
          type: "plant", name: "Yard excavator", prestartKind: "excavator",
          reading: 1200, readingUnit: "hours",
        },
      },
    ],
  });
}

export async function seedUsWorld(env) {
  await seedCompany(env, {
    companyId: US_COMPANY,
    region: "US",
    taxRate: 8.25,
    name: "Lone Star Civil",
    legalName: "Lone Star Civil LLC",
    abn: "12-3456789",
    address: "100 Main St, Austin TX 78701",
    addressParts: { street: "100 Main St", suburb: "Austin", state: "TX", postcode: "78701" },
    phone: "5125550100",
    email: "office@lonestar.test",
    ownerUid: "us-owner",
    ownerName: "Jordan Owner",
    ownerEmail: "owner@lonestar.test",
    staff: [
      { uid: "us-crew", name: "Riley Chen", email: "riley@lonestar.test", role: "operator" },
    ],
    jobs: [
      {
        id: "us-job-today",
        client: "Hill Country Homes",
        address: "200 Oak Ave, Austin TX 78701",
        description: "Site clean",
        date: TODAY,
        assigned: ["us-crew"],
        assignedNames: ["Riley Chen"],
      },
    ],
    fleet: [
      {
        id: "pk1",
        data: { type: "vehicle", name: "Yard pickup", prestartKind: "ute", reading: 44000, readingUnit: "km" },
      },
    ],
  });
}

export async function seedLegacyAuWorld(env) {
  await seedCompany(env, {
    companyId: LEGACY_COMPANY,
    name: "Legacy Yard",
    legalName: "Legacy Yard Pty Ltd",
    abn: "51 824 753 556",
    address: "9 Depot Road, Ipswich QLD 4305",
    addressParts: { street: "9 Depot Road", suburb: "Ipswich", state: "QLD", postcode: "4305" },
    email: "office@legacy.test",
    ownerUid: "legacy-owner",
    ownerName: "Pat Owner",
    ownerEmail: "owner@legacy.test",
  });
}
