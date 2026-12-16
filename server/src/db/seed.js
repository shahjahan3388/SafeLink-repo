import { openDatabase } from './database.js';
import { runMigrations } from './migrate.js';
import { hashPassword, newId } from '../utils/crypto.js';
import { fileURLToPath } from 'node:url';

export function seedDatabase(db) {
  const now = new Date().toISOString();

  // 1. Seed Demo Users (Citizen, Trusted Contact user, Medical Responder, Admin)
  const usersCount = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  if (usersCount === 0) {
    const citizenId = newId();
    const contactUserId = newId();
    const responderMedId = newId();
    const responderFireId = newId();
    const adminId = newId();

    const insertUser = db.prepare(`
      INSERT INTO users (id, name, email, phone, password_hash, role, responder_role, region, token_version, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    insertUser.run(
      citizenId,
      'Ayesha Khan (Demo Citizen)',
      'citizen@safelink.pk',
      '+923001234567',
      hashPassword('SafeLink#2026'),
      'user',
      null,
      'Islamabad',
      now,
      now
    );

    insertUser.run(
      contactUserId,
      'Bilal Ahmed (Demo Trusted Contact)',
      'contact@safelink.pk',
      '+923007654321',
      hashPassword('SafeLink#2026'),
      'user',
      null,
      'Lahore',
      now,
      now
    );

    insertUser.run(
      responderMedId,
      'Dr. Sana Tariq (Medical Responder)',
      'responder.medical@safelink.pk',
      '+923011112233',
      hashPassword('Responder#2026'),
      'responder',
      'medical',
      'Islamabad',
      now,
      now
    );

    insertUser.run(
      responderFireId,
      'Usman Raza (Fire & Rescue Responder)',
      'responder.fire@safelink.pk',
      '+923022223344',
      hashPassword('Responder#2026'),
      'responder',
      'fire',
      'Lahore',
      now,
      now
    );

    insertUser.run(
      adminId,
      'SafeLink Admin',
      'admin@safelink.pk',
      '+923009998877',
      hashPassword('Admin#2026'),
      'admin',
      null,
      'Islamabad',
      now,
      now
    );

    // Seed trusted contacts for citizen
    const insertContact = db.prepare(`
      INSERT INTO trusted_contacts (id, owner_id, name, relationship, phone, email, linked_user_id, notify_consent, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertContact.run(
      newId(),
      citizenId,
      'Bilal Ahmed',
      'Brother',
      '+923007654321',
      'contact@safelink.pk',
      contactUserId,
      1,
      now,
      now
    );
    insertContact.run(
      newId(),
      citizenId,
      'Zainab Khan',
      'Mother',
      '+923331112233',
      'zainab.family@example.com',
      null,
      1,
      now,
      now
    );
  }

  // 2. Seed Reviewed First-Aid Library (offline-ready, versioned, medical review metadata)
  const faCount = db.prepare('SELECT COUNT(*) as c FROM first_aid_articles').get().c;
  if (faCount === 0) {
    const articles = [
      {
        slug: 'severe-bleeding-control',
        title: 'Severe Bleeding Control',
        category: 'Trauma & Wounds',
        summary: 'Immediate steps to slow life-threatening external bleeding while waiting for professional medical care.',
        warning_signs: [
          'Blood spurting or pooling rapidly on the ground',
          'Soaked clothing or bandages that bleed through',
          'Confusion, pale/clammy skin, dizziness, or rapid breathing (signs of shock)',
        ],
        steps: [
          'Ensure the scene is safe for you before approaching.',
          'Call or have someone call emergency medical services immediately.',
          'Apply firm, direct pressure directly over the wound using clean gauze, cloth, or gloved hands.',
          'If blood soaks through, place another clean pad on top—do NOT remove the first pad.',
          'Keep the injured person lying down and warm until medical help arrives.',
        ],
        when_to_seek_help: 'Seek emergency medical care immediately for any heavy, uncontrolled bleeding, deep wounds, or signs of shock.',
        content_version: '1.2.0',
        reviewed_by: 'Pakistan Emergency Medicine Review Panel (Demo Reference)',
        reviewed_at: '2026-01-15',
      },
      {
        slug: 'heatstroke-and-dehydration',
        title: 'Heatstroke & Severe Heat Exhaustion',
        category: 'Environmental Emergencies',
        summary: 'Recognizing and cooling someone experiencing dangerous heat illness during extreme Pakistani summer temperatures.',
        warning_signs: [
          'High body temperature with confusion, slurred speech, or loss of consciousness',
          'Hot, dry skin or heavy sweating followed by sudden weakness',
          'Rapid pulse, severe headache, nausea, or vomiting',
        ],
        steps: [
          'Move the person immediately to shade or an air-conditioned space.',
          'Remove excess outer clothing and loosen tight garments.',
          'Cool the body rapidly using cool wet cloths, fanning, or ice packs on the neck, armpits, and groin.',
          'Only give small sips of cool water or ORS if the person is fully alert and not vomiting.',
          'Do NOT give fluids to anyone who is confused, drowsy, or unconscious.',
        ],
        when_to_seek_help: 'Call emergency medical help at once if there is confusion, fainting, seizures, or temperature above 40°C.',
        content_version: '1.1.0',
        reviewed_by: 'Community First-Aid Advisory Board (Demo Reference)',
        reviewed_at: '2026-01-20',
      },
      {
        slug: 'choking-adult-first-aid',
        title: 'Choking in Conscious Adults',
        category: 'Airway & Breathing',
        summary: 'First-aid actions when an adult airway is blocked and the person cannot cough or speak.',
        warning_signs: [
          'Person clutches their throat (universal choking sign)',
          'Unable to speak, cough forcefully, or breathe',
          'High-pitched wheezing or bluish lips/face',
        ],
        steps: [
          'Ask "Are you choking?" If they can cough forcefully, encourage them to keep coughing.',
          'If they cannot speak or cough, stand behind them and deliver up to 5 firm back blows between the shoulder blades with the heel of your hand.',
          'If the obstruction remains, perform up to 5 abdominal thrusts (place a fist just above the navel, grasp with other hand, pull inward and upward).',
          'Alternate 5 back blows and 5 abdominal thrusts until the object clears or help arrives.',
          'If the person becomes unresponsive, lower them gently to the floor and call emergency services immediately.',
        ],
        when_to_seek_help: 'Seek urgent medical care after any abdominal thrusts or if breathing remains difficult after clearing.',
        content_version: '1.0.0',
        reviewed_by: 'Pakistan Emergency Medicine Review Panel (Demo Reference)',
        reviewed_at: '2026-01-10',
      },
      {
        slug: 'burns-thermal-chemical',
        title: 'Thermal & Minor Burn Care',
        category: 'Burns & Scalds',
        summary: 'Safe immediate cooling for burns without applying harmful household substances.',
        warning_signs: [
          'Burns larger than the palm of the person’s hand',
          'Burns on the face, hands, feet, groin, or over a major joint',
          'Charred, white, or leathery skin, or signs of smoke inhalation',
        ],
        steps: [
          'Stop the burning process safely and remove nearby rings, watches, or non-stuck clothing.',
          'Cool the burn under cool (NOT ice-cold) running water for at least 20 minutes.',
          'Cover loosely with clean non-fluffy cling film or a sterile dressing.',
          'NEVER apply toothpaste, butter, oil, turmeric, or ice directly to a burn.',
          'Do not pop blisters.',
        ],
        when_to_seek_help: 'Go to a hospital immediately for large burns, electrical/chemical burns, facial burns, or burns in children/elderly.',
        content_version: '1.1.0',
        reviewed_by: 'Community First-Aid Advisory Board (Demo Reference)',
        reviewed_at: '2026-01-18',
      },
      {
        slug: 'flood-and-electrical-safety',
        title: 'Flood & Monsoon Electrical Safety',
        category: 'Disaster Preparedness',
        summary: 'Protecting yourself and family from electrocution and waterborne hazards during urban flooding.',
        warning_signs: [
          'Downed power lines or sparking transformers near standing water',
          'Tingling sensation when touching damp walls or appliances',
          'Rapidly rising water inside living areas',
        ],
        steps: [
          'Never walk or drive through moving floodwater or water touching electrical poles.',
          'If safe and dry to do so, switch off the main electrical breaker before water reaches outlets.',
          'Do NOT touch someone who is being electrocuted—turn off the power source first before approaching.',
          'Move to higher ground with essential documents, drinking water, and medications.',
        ],
        when_to_seek_help: 'Seek emergency care immediately after any electric shock (even if the person feels fine) or near-drowning.',
        content_version: '1.0.0',
        reviewed_by: 'Disaster Preparedness Medical Review (Demo Reference)',
        reviewed_at: '2026-02-01',
      },
    ];

    const insertFa = db.prepare(`
      INSERT INTO first_aid_articles (
        id, slug, title, category, summary, warning_signs, steps,
        when_to_seek_help, content_version, reviewed_by, reviewed_at, offline_available
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    for (const a of articles) {
      insertFa.run(
        newId(),
        a.slug,
        a.title,
        a.category,
        a.summary,
        JSON.stringify(a.warning_signs),
        JSON.stringify(a.steps),
        a.when_to_seek_help,
        a.content_version,
        a.reviewed_by,
        a.reviewed_at
      );
    }
  }

  // 3. Seed Officially Sourced Emergency Contacts (strictly verified public numbers with official sources)
  const ecCount = db.prepare('SELECT COUNT(*) as c FROM emergency_contacts').get().c;
  if (ecCount === 0) {
    const contacts = [
      {
        region: 'Punjab',
        label: 'Rescue 1122 (Emergency Ambulance, Fire & Rescue)',
        phone_number: '1122',
        source_name: 'Punjab Emergency Service (Rescue 1122)',
        source_url: 'https://www.rescue.gov.pk/',
        verified_at: '2026-01-15',
        verified: 1,
      },
      {
        region: 'Khyber Pakhtunkhwa',
        label: 'Rescue 1122 KP (Emergency Medical & Rescue)',
        phone_number: '1122',
        source_name: 'Rescue 1122 Khyber Pakhtunkhwa',
        source_url: 'https://www.rescue1122.kp.gov.pk/',
        verified_at: '2026-01-15',
        verified: 1,
      },
      {
        region: 'Islamabad',
        label: 'Islamabad Police Emergency Helpline',
        phone_number: '15',
        source_name: 'Islamabad Capital Territory Police',
        source_url: 'https://islamabadpolice.gov.pk/',
        verified_at: '2026-01-15',
        verified: 1,
      },
      {
        region: 'Islamabad',
        label: 'Rescue 1122 / Emergency Response',
        phone_number: '1122',
        source_name: 'Capital Emergency Service',
        source_url: 'https://www.cda.gov.pk/',
        verified_at: '2026-01-15',
        verified: 1,
      },
      {
        region: 'National',
        label: 'National Highways & Motorway Police Helpline',
        phone_number: '130',
        source_name: 'National Highways & Motorway Police (NHMP)',
        source_url: 'https://nhmp.gov.pk/',
        verified_at: '2026-01-15',
        verified: 1,
      },
      {
        region: 'Sindh',
        label: 'Edhi Ambulance Emergency Helpline',
        phone_number: '115',
        source_name: 'Edhi Foundation Official Directory',
        source_url: 'https://edhi.org/',
        verified_at: '2026-01-15',
        verified: 1,
      },
      {
        region: 'Sindh',
        label: 'Sindh Police Madadgar Emergency',
        phone_number: '15',
        source_name: 'Sindh Police Official Portal',
        source_url: 'https://www.sindhpolice.gov.pk/',
        verified_at: '2026-01-15',
        verified: 1,
      },
      {
        region: 'Balochistan',
        label: 'Unverified Local Clinic Line (Pending Admin Verification)',
        phone_number: '081-0000000',
        source_name: 'Pending Regional Directory Audit',
        source_url: 'https://www.ndma.gov.pk/',
        verified_at: null,
        verified: 0,
      },
    ];

    const insertEc = db.prepare(`
      INSERT INTO emergency_contacts (
        id, region, label, phone_number, source_name, source_url, verified_at, verified, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    for (const c of contacts) {
      insertEc.run(
        newId(),
        c.region,
        c.label,
        c.phone_number,
        c.source_name,
        c.source_url,
        c.verified_at,
        c.verified,
        now,
        now
      );
    }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const db = openDatabase();
  runMigrations(db);
  seedDatabase(db);
  console.log('SafeLink Pakistan database seeded successfully.');
  db.close();
}
