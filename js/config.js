/* =====================================================================
   SIMS – Spare Inventory Management System · Prostarm Info Systems Ltd.
   Runtime configuration. This is the ONLY file you edit to switch
   between local testing and the live Power Automate backend.
   ===================================================================== */
window.SIMS_CONFIG = {
  appName: 'Spare Inventory Management System',
  shortName: 'SIMS',
  version: '1.4.2',

  /* Data backend
     'local'         – everything stays in this browser (localStorage). Use for offline testing / demos.
     'powerautomate' – reads & writes go to the Power Automate HTTP flows below (SharePoint lists).   */
  backend: 'powerautomate',

  /* Where the user list comes from
     'file'       – users.json next to index.html (testing, or a private site)
     'sharepoint' – (backend 'powerautomate') users.json in SharePoint SIMS Files/Data, returned by flow SIMS-04 only after a
                    correct password, so the published site holds no staff data. Use this for GitHub Pages. */
  usersFrom: 'sharepoint',

  /* Sign-in
     'local' – user ID + password checked against users.json (demo / pilot)
     'entra' – Microsoft Entra ID (Azure AD) single sign-on via MSAL; role still mapped from users.json */
  auth: 'local',

  powerAutomate: {
    // >>> PASTE HERE the HTTP URL of each flow (Power Automate → flow → trigger → HTTP URL)
    snapshotUrl: 'https://default000090a2d8654861ba6937e8e47451.72.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/06/workflows/ac08c439d833403fb31e5474a7df317c/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=RaKNC8uivjLtv-Lh5kKJrJZyMi9gm-86hhwRrONLpys',   // SIMS-01  Read snapshot + change sets
    commitUrl: 'https://default000090a2d8654861ba6937e8e47451.72.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/05/workflows/387dc2a525844a5986bbb497a214fb9a/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=_knKS7ZWKnnZw_owxvgIt8vo50KhRJvFz58ekliVfDQ',     // SIMS-02  Commit change set (also sends its Outlook / WhatsApp notifications) and compaction
    uploadUrl: 'https://default000090a2d8654861ba6937e8e47451.72.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/25/workflows/1b90a6009d924d1093be306d22d08f37/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=9lGi7sCjgOpAJ8p5Af4YZUNd10quUXfxOzu7sXzseFI',     // SIMS-03  Upload faulty-spare photo to the SharePoint library
    authUrl: 'https://default000090a2d8654861ba6937e8e47451.72.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/21/workflows/8cb302aae2c8449d93d34199880c9845/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=XWmNV0DifvB8ADHn6LhnS_PofAvmLSgDy8Bf9d_epO4',       // SIMS-04  Sign-in, change password, reset password (SharePoint list SIMS_Credentials)
    sharedKey: 'sims-4c04dfaacde66fa3df2d35c895841155',     // sent as header x-sims-key; each flow rejects calls without it
    timeoutMs: 30000,
    // Every flow call costs Power Automate actions (daily limit of the flow owner). SIMS reads others' changes only
    // from the visible tab while it is in use – raise these if the flows are still slowed down.
    pollSeconds: 120,        // read changes every 2 min while the tab is visible and in use
    navPullSeconds: 60,      // opening another page reads changes only if the last read is older than this
    idleStopMinutes: 10,     // no clicks / keys for this long → no reads until the user is back
    maxBackoffSeconds: 600   // after errors wait longer each time, up to 10 min
  },

  entra: {
    clientId: '',                                   // App registration (SPA) client ID
    tenantId: '',                                   // Prostarm tenant ID
    redirectUri: '',                                // e.g. https://<org>.github.io/sims/
    msalCdn: 'https://cdn.jsdelivr.net/npm/@azure/msal-browser@3.27.0/lib/msal-browser.min.js'
  },

  /* Business rules */
  hoLocation: 'HO',
  /* HO TRCE locations – each with its own spare inventory, approvals, Spare Dispatcher and repair centre.
     Mumbai keeps the code HO (all data before 1.2), shown as HO-MUM. The same list is in flow SIMS-02 (server check). */
  hoLocations: [{ code: 'HO', id: 'HO-MUM', city: 'Mumbai' }, { code: 'HO-PUN', id: 'HO-PUN', city: 'Pune' }, { code: 'HO-AMD', id: 'HO-AMD', city: 'Ahmedabad' }],
  issuePreference: 'REPAIRED_FIRST',   // 'REPAIRED_FIRST' consumes refurbished stock before new; or 'NEW_FIRST'
  /* SLA: hours from raising the request until the spare is with the engineer (by priority) */
  slaHours: { P1: 24, P2: 48, P3: 72 },
  /* Spare Dispatcher: hours from HO TRCE approval to dispatch before the dispatcher and HO TRCE are reminded */
  dispatchSlaHours: { P1: 4, P2: 12, P3: 24 },
  /* Components Inventory
     componentSharedBranches – branch codes whose Branch TRCE users share ONE component stock (e.g. ['WB-Kolkata']).
                               Empty = every Branch TRCE user has their own stock (recommended).
     componentReceiptReminderDays – remind the recipient (and HO TRCE) when a transfer is not confirmed after this many days */
  /* 1.3.6 TRCE Performance Monitoring (Reports → TRCE PERFORMANCE MONITORING, HO Admin + HO TRCE)
     tatDays            – repair turnaround target in working days from handover to the TRCE person
     handoverDays       – repaired units handed over for dispatch within this many working days of the repair
     weeklyOff          – days of the week that are not working days (0 = Sunday … 6 = Saturday); holidays from Masters → Holiday Master
     complexityWeights  – weight per "Repair complexity" in the Spare Master (blank = 1) */
  trceKpi: { tatDays: 3, handoverDays: 1, weeklyOff: [0], complexityWeights: { Low: 1, Medium: 1.5, High: 2 },
    /* 1.3.7 scorecard (from TRCE_Technician.xlsx): weight, better if, threshold (50%), achievable (75%), target (100%) per KPI.
       KPI score: Higher – ≥ target 100%, achievable→target 75–100%, threshold→achievable 50–75%, below threshold 0 (Lower: mirrored).
       Overall score = Σ weighted score ÷ Σ weight of the KPIs that have an actual. Rating bands below; a serious safety / ethics
       incident caps the rating at Needs improvement (score capped at incidentCap). */
    scorecard: {
      tat: { unit: '%', weight: 0.25, better: 'Higher', threshold: 0.80, achievable: 0.90, target: 0.97, frequency: 'Monthly' },
      perday: { unit: 'Units', weight: 0.10, better: 'Higher', threshold: 1, achievable: 3, target: 5, frequency: 'Monthly' },
      beyond: { unit: '%', weight: 0.10, better: 'Lower', threshold: 0.15, achievable: 0.08, target: 0.03, frequency: 'Monthly' },
      notrep: { unit: '%', weight: 0.20, better: 'Lower', threshold: 0.20, achievable: 0.12, target: 0.05, frequency: 'Monthly' },
      samecomp: { unit: '%', weight: 0.08, better: 'Higher', threshold: 0.85, achievable: 0.95, target: 1.00, frequency: 'Monthly' },
      scrap: { unit: '%', weight: 0.07, better: 'Lower', threshold: 0.15, achievable: 0.10, target: 0.05, frequency: 'Monthly' },
      jobcard: { unit: '%', weight: 0.12, better: 'Higher', threshold: 0.85, achievable: 0.95, target: 1.00, frequency: 'Monthly' },
      handover: { unit: '%', weight: 0.08, better: 'Higher', threshold: 0.80, achievable: 0.90, target: 0.98, frequency: 'Monthly' }
    },
    ratingBands: [[0.95, 'Outstanding'], [0.85, 'Exceeds expectations'], [0.70, 'Meets expectations'], [0.55, 'Needs improvement']], ratingBelow: 'Unsatisfactory', incidentCap: 0.69,
    /* 1.3.9 HO TRCE (Head of TRCE) scorecard – from Head_of_TRCE.xlsx (same scoring and rating as above). Scope: the TRCE work of the
       HO TRCE locations of the person (Central TRCE there + branches whose "HO TRCE location" is there); HO TRCE Head / All = all branches.
       KPIs without SIMS data take their figures from Masters → KPI inputs (HO TRCE): plan, root-cause actions, reco, escalations. */
    holdDays: 7, repeatDays: 60,
    headScorecard: {
      tat: { unit: '%', weight: 0.14, better: 'Higher', threshold: 0.80, achievable: 0.90, target: 0.97, frequency: 'Monthly' },
      beyond: { unit: '%', weight: 0.07, better: 'Lower', threshold: 0.15, achievable: 0.08, target: 0.03, frequency: 'Monthly' },
      plan: { unit: '%', weight: 0.06, better: 'Higher', threshold: 0.85, achievable: 0.95, target: 1.00, frequency: 'Monthly' },
      hold: { unit: '%', weight: 0.05, better: 'Lower', threshold: 0.15, achievable: 0.08, target: 0.03, frequency: 'Monthly' },
      notrep: { unit: '%', weight: 0.12, better: 'Lower', threshold: 0.20, achievable: 0.12, target: 0.05, frequency: 'Monthly' },
      repeat: { unit: '%', weight: 0.08, better: 'Lower', threshold: 0.08, achievable: 0.05, target: 0.02, frequency: 'Monthly' },
      rca: { unit: '%', weight: 0.05, better: 'Higher', threshold: 0.60, achievable: 0.80, target: 1.00, frequency: 'Quarterly' },
      cost: { unit: '% of standard', weight: 0.07, better: 'Lower', threshold: 1.10, achievable: 1.00, target: 0.90, frequency: 'Monthly' },
      scrap: { unit: '%', weight: 0.05, better: 'Lower', threshold: 0.15, achievable: 0.10, target: 0.05, frequency: 'Monthly' },
      samecomp: { unit: '%', weight: 0.05, better: 'Higher', threshold: 0.85, achievable: 0.95, target: 1.00, frequency: 'Monthly' },
      stockvar: { unit: '%', weight: 0.04, better: 'Lower', threshold: 0.03, achievable: 0.015, target: 0.005, frequency: 'Monthly' },
      reco: { unit: '%', weight: 0.04, better: 'Higher', threshold: 0.75, achievable: 0.90, target: 1.00, frequency: 'Monthly' },
      jobcard: { unit: '%', weight: 0.08, better: 'Higher', threshold: 0.85, achievable: 0.95, target: 1.00, frequency: 'Monthly' },
      handover: { unit: '%', weight: 0.06, better: 'Higher', threshold: 0.80, achievable: 0.90, target: 0.98, frequency: 'Monthly' },
      escal: { unit: 'Count', weight: 0.04, better: 'Lower', threshold: 4, achievable: 2, target: 0, frequency: 'Monthly' }
    } },
  componentSharedBranches: [],
  componentReceiptReminderDays: 3,
  faultyReminderDays: [3, 7, 15],      // Engineer → Branch TRCE → HO TRCE
  repairReminderDays: [3, 5, 7],       // 1.4.2 (SLA sheet 16-Dec-2026): was 5 / 10 / 15 – branch and HO repairs
  /* 1.4.2 Notifications (SLA sheet 16-Dec-2026)
     Bell: only alerts that need the user's action, and SLA reminders / breaches. Information alerts go by e-mail only.
     Channels: Outlook e-mail (address from Masters → Employee Master, else Users & Roles) and, when switched on,
     WhatsApp (Employee Master "Mobile") for action and SLA alerts. No Teams.
     notifyAlso: extra recipients per alert (roles) – they get the e-mail; for SLA reminders also the bell.
                 "EVENT@n" = only reminder step n. HELPDESK = HD Team. */
  notifications: {
    email: true,
    whatsapp: { enabled: false, alerts: 'bell', countryCode: '91' },   // alerts: 'bell' = action + SLA alerts only; 'crit' = urgent only
    notifyAlso: {
      'FAULTY_RETURN_REMINDER@2': ['HO_ADMIN'], 'FAULTY_RETURN_REMINDER@3': ['HO_ADMIN'], 'REPAIR_PENDING@3': ['HO_ADMIN'],
      LOW_STOCK: ['HELPDESK'], COMP_LOW_STOCK: ['HELPDESK'], SPARE_NOT_WORKING: ['HO_ADMIN'], SHORT_RECEIPT: ['HO_TRCE'],
      DFR_RECEIPT_DISCREPANCY: ['HO_TRCE'], DFR_RETURN_DISCREPANCY: ['HO_TRCE'], REPAIR_BACK_TO_HO: ['HO_ADMIN'],
      REQUEST_FOR_RECOMMENDATION: ['HELPDESK'], RECOMMENDATION_SUBMITTED: ['HELPDESK'], REQUEST_FOR_APPROVAL: ['HELPDESK'], FINAL_APPROVAL: ['HELPDESK'],
      REQUEST_REJECTED: ['HELPDESK'], RETURNED_FOR_CLARIFICATION: ['HELPDESK'], CLARIFICATION_RECEIVED: ['HELPDESK'], PROCUREMENT_REQUIRED: ['HELPDESK']
    }
  },
  clientReminderSweep: true,           // local mode: the app raises reminders on sign-in. In PA mode a scheduled flow does it.
  sessionTimeoutMin: 30,
  maxPhotoPx: 1000,                    // photos are resized in the browser before upload
  currency: 'INR',

  /* Demo */
  /* First start
     false – live: Prostarm masters (js/masters.js) + Mumbai HO opening stock, nothing else
     true  – training: the same masters + 6 months of SIMULATED transactions, labelled as training data */
  sampleData: false,
  demoPassword: '',           // common first-time password; shown on the sign-in page only in training mode

  /* Passwords (auth: 'local')
     Every user first signs in with the common password and must set their own password at once.
     Personal passwords are never stored in users.json or in SIMS data:
       backend 'powerautomate' – flow SIMS-04 keeps a salted hash in the SharePoint list SIMS_Credentials
                                 (only the flow's service account can open that list)
       backend 'local'         – a separate store in this browser only (testing)
     commonPasswordHash = SHA-256 of 'SIMS-COMMON|' + common password. To change the common password,
     replace this hash (and the COMMON_HASH environment variable of flow SIMS-04). */
  commonPasswordHash: '',   // published site: flow SIMS-04 checks the common password (environment variable SIMS Common Password Hash)
  passwordPolicy: { minLength: 8, maxFailed: 5, lockMinutes: 15 },

  /* Excel read/write (SheetJS 0.18.5, Apache-2.0) ships in js/vendor and works offline.
     This CDN copy is only a fallback if the bundled file is missing. */
  cdn: {
    sheetjs: 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.mini.min.js'
  }
};
