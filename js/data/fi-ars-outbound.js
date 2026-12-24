/* Solari ERP — ARS Outbound Final Inspection Engine (YGD-134)
 * - Automated City/County & Jurisdiction Resolver (Address/ZIP -> City, County, Type, Airtable Key)
 * - Automated Final Scheduling Portal Site Resolver (Airtable Blue Book + Portal Guidelines)
 * - Built-in Direct QR Code Decoder (BarcodeDetector + jsQR fallback)
 * - Standardized IP Notation Builder & Voicemail Script Generator
 * - Batch IP TSV/CSV Parser with Nevada / East Division & Riverside Exclusion Guardrails
 * - Featured QA Sample Jobs (Lake Forest Park WA, WA L&I Combo, Nancy Cannon Rental, etc.)
 */
(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  // Curated County / Jurisdiction Lookup for key ARS & iPermit territories (CA, WA, AZ, MA, TX, FL)
  var CITY_COUNTY_MAP = {
    'lake forest park': { county: 'King County', state: 'WA', type: 'Incorporated City' },
    'seattle': { county: 'King County', state: 'WA', type: 'Incorporated City' },
    'bellevue': { county: 'King County', state: 'WA', type: 'Incorporated City' },
    'kirkland': { county: 'King County', state: 'WA', type: 'Incorporated City' },
    'redmond': { county: 'King County', state: 'WA', type: 'Incorporated City' },
    'shoreline': { county: 'King County', state: 'WA', type: 'Incorporated City' },
    'renton': { county: 'King County', state: 'WA', type: 'Incorporated City' },
    'kent': { county: 'King County', state: 'WA', type: 'Incorporated City' },
    'tacoma': { county: 'Pierce County', state: 'WA', type: 'Incorporated City' },
    'everett': { county: 'Snohomish County', state: 'WA', type: 'Incorporated City' },
    'bothell': { county: 'King / Snohomish County', state: 'WA', type: 'Incorporated City' },
    'lynnwood': { county: 'Snohomish County', state: 'WA', type: 'Incorporated City' },
    'spokane': { county: 'Spokane County', state: 'WA', type: 'Incorporated City' },
    'vancouver': { county: 'Clark County', state: 'WA', type: 'Incorporated City' },
    'san jose': { county: 'Santa Clara County', state: 'CA', type: 'Incorporated City' },
    'fremont': { county: 'Alameda County', state: 'CA', type: 'Incorporated City' },
    'oakland': { county: 'Alameda County', state: 'CA', type: 'Incorporated City' },
    'pleasanton': { county: 'Alameda County', state: 'CA', type: 'Incorporated City' },
    'castro valley': { county: 'Alameda County', state: 'CA', type: 'Unincorporated County' },
    'walnut creek': { county: 'Contra Costa County', state: 'CA', type: 'Incorporated City' },
    'danville': { county: 'Contra Costa County', state: 'CA', type: 'Incorporated City' },
    'antioch': { county: 'Contra Costa County', state: 'CA', type: 'Incorporated City' },
    'lafayette': { county: 'Contra Costa County', state: 'CA', type: 'Incorporated City' },
    'orinda': { county: 'Contra Costa County', state: 'CA', type: 'Incorporated City' },
    'discovery bay': { county: 'Contra Costa County', state: 'CA', type: 'Unincorporated County' },
    'sacramento': { county: 'Sacramento County', state: 'CA', type: 'Incorporated City' },
    'carmichael': { county: 'Sacramento County', state: 'CA', type: 'Unincorporated County' },
    'antelope': { county: 'Sacramento County', state: 'CA', type: 'Unincorporated County' },
    'gold river': { county: 'Sacramento County', state: 'CA', type: 'Unincorporated County' },
    'galt': { county: 'Sacramento County', state: 'CA', type: 'Incorporated City' },
    'lincoln': { county: 'Placer County', state: 'CA', type: 'Incorporated City' },
    'penn valley': { county: 'Nevada County', state: 'CA', type: 'Unincorporated County' },
    'los angeles': { county: 'Los Angeles County', state: 'CA', type: 'Incorporated City' },
    'porter ranch': { county: 'Los Angeles County', state: 'CA', type: 'Incorporated City' },
    'sylmar': { county: 'Los Angeles County', state: 'CA', type: 'Incorporated City' },
    'pacoima': { county: 'Los Angeles County', state: 'CA', type: 'Incorporated City' },
    'gardena': { county: 'Los Angeles County', state: 'CA', type: 'Incorporated City' },
    'glendale': { county: 'Los Angeles County', state: 'CA', type: 'Incorporated City' },
    'torrance': { county: 'Los Angeles County', state: 'CA', type: 'Incorporated City' },
    'lakewood': { county: 'Los Angeles County', state: 'CA', type: 'Incorporated City' },
    'irvine': { county: 'Orange County', state: 'CA', type: 'Incorporated City' },
    'huntington beach': { county: 'Orange County', state: 'CA', type: 'Incorporated City' },
    'tustin': { county: 'Orange County', state: 'CA', type: 'Incorporated City' },
    'laguna hills': { county: 'Orange County', state: 'CA', type: 'Incorporated City' },
    'ramona': { county: 'San Diego County', state: 'CA', type: 'Unincorporated County' },
    'san diego': { county: 'San Diego County', state: 'CA', type: 'Incorporated City' },
    'fresno': { county: 'Fresno County', state: 'CA', type: 'Incorporated City' },
    'clovis': { county: 'Fresno County', state: 'CA', type: 'Incorporated City' },
    'corona': { county: 'Riverside County', state: 'CA', type: 'Incorporated City' },
    'palm desert': { county: 'Riverside County', state: 'CA', type: 'Incorporated City' },
    'palm springs': { county: 'Riverside County', state: 'CA', type: 'Incorporated City' },
    'moreno valley': { county: 'Riverside County', state: 'CA', type: 'Incorporated City' },
    'highland': { county: 'San Bernardino County', state: 'CA', type: 'Incorporated City' },
    'redlands': { county: 'San Bernardino County', state: 'CA', type: 'Incorporated City' },
    'oxnard': { county: 'Ventura County', state: 'CA', type: 'Incorporated City' },
    'santa paula': { county: 'Ventura County', state: 'CA', type: 'Incorporated City' },
    'novato': { county: 'Marin County', state: 'CA', type: 'Incorporated City' },
    'vallejo': { county: 'Solano County', state: 'CA', type: 'Incorporated City' },
    'rio vista': { county: 'Solano County', state: 'CA', type: 'Incorporated City' },
    'redwood city': { county: 'San Mateo County', state: 'CA', type: 'Incorporated City' },
    'los altos': { county: 'Santa Clara County', state: 'CA', type: 'Incorporated City' },
    'st. helena': { county: 'Napa County', state: 'CA', type: 'Incorporated City' },
    'santa cruz': { county: 'Santa Cruz County', state: 'CA', type: 'Unincorporated County' },
    'desert hot springs': { county: 'Riverside County', state: 'CA', type: 'Incorporated City' },
    'mesa': { county: 'Maricopa County', state: 'AZ', type: 'Incorporated City' },
    'lexington': { county: 'Middlesex County', state: 'MA', type: 'Incorporated City' }
  };

  var ZIP_PREFIX_COUNTY = {
    '981': { county: 'King County', state: 'WA' },
    '980': { county: 'King / Snohomish County', state: 'WA' },
    '982': { county: 'Snohomish / Whatcom County', state: 'WA' },
    '983': { county: 'Pierce / Kitsap County', state: 'WA' },
    '984': { county: 'Pierce County', state: 'WA' },
    '985': { county: 'Thurston County', state: 'WA' },
    '986': { county: 'Clark County', state: 'WA' },
    '992': { county: 'Spokane County', state: 'WA' },
    '900': { county: 'Los Angeles County', state: 'CA' },
    '902': { county: 'Los Angeles County', state: 'CA' },
    '913': { county: 'Los Angeles County', state: 'CA' },
    '920': { county: 'San Diego County', state: 'CA' },
    '921': { county: 'San Diego County', state: 'CA' },
    '922': { county: 'Riverside County', state: 'CA' },
    '923': { county: 'San Bernardino County', state: 'CA' },
    '925': { county: 'Riverside County', state: 'CA' },
    '926': { county: 'Orange County', state: 'CA' },
    '927': { county: 'Orange County', state: 'CA' },
    '928': { county: 'Orange / Riverside County', state: 'CA' },
    '930': { county: 'Ventura County', state: 'CA' },
    '937': { county: 'Fresno County', state: 'CA' },
    '940': { county: 'San Mateo / Santa Clara County', state: 'CA' },
    '945': { county: 'Alameda / Contra Costa County', state: 'CA' },
    '946': { county: 'Alameda County', state: 'CA' },
    '949': { county: 'Marin / Sonoma County', state: 'CA' },
    '950': { county: 'Santa Clara / Santa Cruz County', state: 'CA' },
    '951': { county: 'Santa Clara County', state: 'CA' },
    '956': { county: 'Sacramento / Placer County', state: 'CA' },
    '958': { county: 'Sacramento County', state: 'CA' }
  };

  // Curated Final Scheduling Portal Guidelines (merges with live Airtable Blue Book records)
  var CURATED_SCHEDULING_PORTALS = {
    'lake forest park, wa': {
      siteName: 'City of Lake Forest Park — CivicPlus Permit Center',
      schedulingMethod: 'Portal + Email Fallback',
      directScheduleUrl: 'https://www.cityoflfp.gov/161/Permits',
      fallbackContact: 'planner@cityoflfp.gov',
      sourceGuideline: 'Airtable Blue Book — WA North City Guide',
      contractorRequired: false,
      advanceNoticeLabel: 'Up to 10 days (Check Portal)',
      docsRequired: 'Printed Electrical & Mechanical Permits',
      correctionPhotosAccepted: false,
      runnerOnPermit: 'jwalker',
      airtableLogin: 'statecitypermit24',
      portalOutageNotice: 'Legacy portal reported non-functional as of 2025-08-05; verify CivicPlus Permit Center or email planner@cityoflfp.gov.',
      specialRule: 'If Combo Electrical + Mechanical in WA, check whether Electrical schedules separately via WA L&I with Auth Code.'
    },
    'washington': {
      siteName: 'WA L&I — Electrical / Mobile Home Combo Inspection Portal',
      schedulingMethod: 'Portal (Permit # + Auth Code)',
      directScheduleUrl: 'https://secure.lni.wa.gov/epis/',
      fallbackContact: '(800) 705-1411',
      sourceGuideline: 'Airtable Blue Book — Washington State L&I Guide',
      contractorRequired: false,
      advanceNoticeLabel: 'Next Business Day (Before Cutoff)',
      docsRequired: 'Printed WA L&I Electrical Permit + Auth Code',
      correctionPhotosAccepted: false,
      runnerOnPermit: 'statecitypermit24',
      airtableLogin: 'statecitypermit24',
      portalOutageNotice: '',
      specialRule: 'WA L&I Electrical & Mobile Home Combo permits schedule via WA L&I portal using Permit # + Access/Auth Code.'
    },
    'seattle, wa': {
      siteName: 'Seattle Services Portal (Accela) — Trade Inspections',
      schedulingMethod: 'Online Portal (Runner Login)',
      directScheduleUrl: 'https://cosaccela.seattle.gov/Portal/',
      fallbackContact: '(206) 684-8900',
      sourceGuideline: 'Airtable Blue Book — Seattle Trade Guide',
      contractorRequired: false,
      advanceNoticeLabel: '2–5 business days',
      docsRequired: 'Printed Permit Card & Approved Plans',
      correctionPhotosAccepted: false,
      runnerOnPermit: 'jwalker',
      airtableLogin: 'statecitypermit24',
      portalOutageNotice: '',
      specialRule: 'Search by Record # without dashes; confirm permit status is Issued (receipts cannot be scheduled).'
    },
    'county of san diego, ca': {
      siteName: 'San Diego County PDS — Citizen Access (Accela)',
      schedulingMethod: 'Online Portal (Runner Login)',
      directScheduleUrl: 'https://publicservices.sandiegocounty.gov/CitizenAccess/',
      fallbackContact: '(858) 565-5920',
      sourceGuideline: 'Airtable Blue Book — County of San Diego',
      contractorRequired: false,
      advanceNoticeLabel: '7 days recommended (Next-day cutoff 3 PM)',
      docsRequired: 'Printed Permit + CF3R (if HVAC)',
      correctionPhotosAccepted: false,
      runnerOnPermit: 'ipermitpro',
      airtableLogin: 'ipermitpro',
      portalOutageNotice: '',
      specialRule: 'Unincorporated County of San Diego (Ramona/Lakeside/Spring Valley) uses County PDS Accela, NOT City of San Diego.'
    },
    'san jose, ca': {
      siteName: 'SJPermits.org — City of San Jose Inspection Scheduler',
      schedulingMethod: 'Online Portal (Guest / Permit #)',
      directScheduleUrl: 'https://portal.sjpermits.org/',
      fallbackContact: '(408) 535-3555',
      sourceGuideline: 'Airtable Blue Book — San Jose Guide',
      contractorRequired: false,
      advanceNoticeLabel: 'Up to 14 days (Window posts 7:30 AM day-of)',
      docsRequired: 'Printed Permit PDF on site',
      correctionPhotosAccepted: false,
      runnerOnPermit: 'ipermitpro',
      airtableLogin: 'ipermitpro',
      portalOutageNotice: '',
      specialRule: 'Service Champions North ladder/tech jobs reassign to Jess & Jose.'
    },
    'county of sacramento-downtown, ca': {
      siteName: 'Sacramento County Building Permits & Inspection (Accela)',
      schedulingMethod: 'Online Portal (Runner Login)',
      directScheduleUrl: 'https://actonline.saccounty.gov/CitizenAccess/',
      fallbackContact: '(916) 875-5296',
      sourceGuideline: 'Airtable Blue Book — Sacramento County',
      contractorRequired: false,
      advanceNoticeLabel: '7 days recommended',
      docsRequired: 'Printed Permit + HERS (HVAC)',
      correctionPhotosAccepted: false,
      runnerOnPermit: 'ipermitpro',
      airtableLogin: 'ipermitpro',
      portalOutageNotice: '',
      specialRule: 'Verify Unincorporated Sacramento County (Carmichael, Antelope, Gold River) vs. City of Sacramento.'
    },
    'los angeles, ca': {
      siteName: 'LADBS — Automated Inspection Request System',
      schedulingMethod: 'Online Portal (Guest / Permit #)',
      directScheduleUrl: 'https://www.ladbsservices2.lacity.org/OnlineServices/',
      fallbackContact: '(888) 524-2845',
      sourceGuideline: 'Airtable Blue Book — City of Los Angeles (LADBS)',
      contractorRequired: false,
      advanceNoticeLabel: 'Next business day (Cutoff 3 PM PT)',
      docsRequired: 'Printed Permit + CF3R (HVAC)',
      correctionPhotosAccepted: false,
      runnerOnPermit: 'ipermitpro',
      airtableLogin: 'ipermitpro',
      portalOutageNotice: '',
      specialRule: 'Enter 15-digit LADBS Permit # without hyphens; check morning-of inspector route.'
    },
    'huntington beach, ca': {
      siteName: 'City of Huntington Beach — eTRAKiT Inspection Portal',
      schedulingMethod: 'Online Portal (Runner Login)',
      directScheduleUrl: 'https://hbaca.huntingtonbeachca.gov/',
      fallbackContact: '(714) 536-5241',
      sourceGuideline: 'Airtable Blue Book — Huntington Beach',
      contractorRequired: false,
      advanceNoticeLabel: '7 days recommended',
      docsRequired: 'Printed Permit Card',
      correctionPhotosAccepted: false,
      runnerOnPermit: 'ipermitpro',
      airtableLogin: 'ipermitpro',
      portalOutageNotice: '',
      specialRule: 'US Residential VPN required if eTRAKiT returns HTTP 403.'
    },
    'irvine, ca': {
      siteName: 'City of Irvine — IrvineReady! Online Inspection Portal',
      schedulingMethod: 'Online Portal (Runner Login)',
      directScheduleUrl: 'https://irvineready.cityofirvine.org/',
      fallbackContact: '(949) 724-6396',
      sourceGuideline: 'Airtable Blue Book — Irvine Guide',
      contractorRequired: false,
      advanceNoticeLabel: 'Up to 14 days',
      docsRequired: 'Printed Permit + Approved Job Copy',
      correctionPhotosAccepted: false,
      runnerOnPermit: 'ipermitpro',
      airtableLogin: 'ipermitpro',
      portalOutageNotice: '',
      specialRule: 'Strip street suffix when searching by address if Permit # lookup misses.'
    },
    'county of alameda, ca': {
      siteName: 'Alameda County Public Works — Citizen Access Portal',
      schedulingMethod: 'Online Portal (Runner Login)',
      directScheduleUrl: 'https://acpermit.acgov.org/CitizenAccess/',
      fallbackContact: '(510) 670-5440',
      sourceGuideline: 'Airtable Blue Book — Unincorporated Alameda County',
      contractorRequired: false,
      advanceNoticeLabel: '7 days recommended',
      docsRequired: 'Printed Permit PDF',
      correctionPhotosAccepted: false,
      runnerOnPermit: 'ipermitpro',
      airtableLogin: 'ipermitpro',
      portalOutageNotice: '',
      specialRule: 'Castro Valley & San Lorenzo schedule under Unincorporated County of Alameda.'
    },
    'county of contra costa, ca': {
      siteName: 'Contra Costa County — ePermits Center (Accela)',
      schedulingMethod: 'Online Portal (Runner Login)',
      directScheduleUrl: 'https://epermits.cccounty.us/CitizenAccess/',
      fallbackContact: '(925) 655-2700',
      sourceGuideline: 'Airtable Blue Book — Contra Costa County',
      contractorRequired: false,
      advanceNoticeLabel: '7 days recommended',
      docsRequired: 'Printed Permit PDF',
      correctionPhotosAccepted: false,
      runnerOnPermit: 'ipermitpro',
      airtableLogin: 'ipermitpro',
      portalOutageNotice: '',
      specialRule: 'Confirm County jurisdiction for Lafayette/Orinda/Discovery Bay permits.'
    },
    'fremont, ca': {
      siteName: 'City of Fremont — Citizen Access (Accela)',
      schedulingMethod: 'Online Portal (Runner Login)',
      directScheduleUrl: 'https://aca-prod.accela.com/FREMONT/',
      fallbackContact: '(510) 494-4400',
      sourceGuideline: 'Airtable Blue Book — Fremont',
      contractorRequired: false,
      advanceNoticeLabel: '7 days recommended',
      docsRequired: 'Printed Permit + CF3R (HVAC)',
      correctionPhotosAccepted: false,
      runnerOnPermit: 'ipermitpro',
      airtableLogin: 'ipermitpro',
      portalOutageNotice: '',
      specialRule: ''
    },
    'torrance, ca': {
      siteName: 'City of Torrance — Automated IVR Line (310-618-5901)',
      schedulingMethod: 'Call Inspector / IVR',
      directScheduleUrl: 'https://www.torranceca.gov/our-city/community-development/building-and-safety',
      fallbackContact: '310-618-5901 (Code 390 Mechanical)',
      sourceGuideline: 'Airtable Blue Book — Torrance IVR Guide',
      contractorRequired: false,
      advanceNoticeLabel: 'Next day (Resets ~2:00 PM PT)',
      docsRequired: 'Printed Permit on site',
      correctionPhotosAccepted: false,
      runnerOnPermit: 'N/A (IVR)',
      airtableLogin: 'N/A (IVR)',
      portalOutageNotice: '',
      specialRule: 'Dial 310-618-5901 -> Permit # + # -> Code 390. Only 1 date offered; resets ~2:00 PM.'
    }
  };

  // Curated Featured ARS Outbound QA Walkthrough Jobs (Dec 23 Walkthrough — Mariel, Johnle, JP)
  var ARS_FEATURED_QA_JOBS = [
    {
      id: 'fi-ob-2281613',
      jobNumber: '2281613',
      homeowner: 'Ben Goodrich',
      phone: '(206) 555-0148',
      email: 'hk1@gmail.com',
      tenant: { name: '', phone: '' },
      streetAddress: '4728 NE Shore Dr, Lake Forest Park, WA 98155',
      assignedCity: 'Lake Forest Park',
      state: 'WA',
      zip: '98155',
      company: 'ARS — Blue Flame Heating (BFH-WA-01)',
      contractorId: 'BFH-WA-01',
      jobType: 'Furnace Final (Combo: Electrical + Mechanical)',
      permitsUploaded: ['Electrical Permit', 'Mechanical Permit'],
      permitNumber: '260-0610',
      authCode: '497367',
      requirement: 'Standard, ladder: no',
      permitStatus: 'Issued',
      hersStatus: '',
      mailingStatus: 'Emailed',
      inspectionStatus: 'Pending',
      tagName: 'CALL H/O · COMBO PERMIT',
      numberOfCalls: 0,
      queueStatus: 'Queued',
      isDuplicateAccount: false,
      priorFailedAccountId: '',
      hasQrPermit: true,
      decodedQrUrl: '',
      runnerOnPermit: 'jwalker',
      airtableLogin: 'statecitypermit24',
      lastNoteDate: '12/23/2026',
      lastNote: 'QA Walkthrough Sample: Combo Electrical + Mechanical in Lake Forest Park, WA. Verify CivicPlus outage notice + WA L&I Electrical scheduling with Auth Code 497367.',
      scheduledDate: '',
      callNote: '',
      textlineSent: false,
      claimedById: '',
      claimedByName: '',
      claimedAt: 0,
      completedById: '',
      completedByName: '',
      completedAt: 0,
      handlingSec: 0,
      updatedAt: 0,
      isArsFeatured: true
    },
    {
      id: 'fi-ob-2281740',
      jobNumber: '2281740',
      homeowner: 'Ms. Nancy Cannon',
      phone: '(206) 555-0192',
      email: 'ncannon.rentals@example.com',
      tenant: { name: 'Mr. Diaz', phone: '(206) 555-0164' },
      streetAddress: '14220 35th Ave NE, Seattle, WA 98125',
      assignedCity: 'Seattle',
      state: 'WA',
      zip: '98125',
      company: 'ARS — Blue Flame Heating (BFH-WA-01)',
      contractorId: 'BFH-WA-01',
      jobType: 'Heat Pump + Panel Final (Rental Property)',
      permitsUploaded: ['Mechanical Permit', 'WA L&I Electrical Permit'],
      permitNumber: '6984412-MC',
      authCode: '882914',
      requirement: 'Standard, ladder: no',
      permitStatus: 'Issued',
      hersStatus: '',
      mailingStatus: 'Emailed',
      inspectionStatus: 'Pending',
      tagName: 'TENANT REFERRAL',
      numberOfCalls: 1,
      queueStatus: '2nd Call',
      isDuplicateAccount: true,
      priorFailedAccountId: '2274901',
      hasQrPermit: false,
      decodedQrUrl: '',
      runnerOnPermit: 'jwalker',
      airtableLogin: 'statecitypermit24',
      lastNoteDate: '12/22/2026',
      lastNote: 'Rental property — owner Ms. Nancy Cannon referred scheduling access to Tenant Mr. Diaz. Prior account #2274901 had a failed rough inspection.',
      scheduledDate: '',
      callNote: '',
      textlineSent: false,
      claimedById: '',
      claimedByName: '',
      claimedAt: 0,
      completedById: '',
      completedByName: '',
      completedAt: 0,
      handlingSec: 0,
      updatedAt: 0,
      isArsFeatured: true
    },
    {
      id: 'fi-ob-2281895',
      jobNumber: '2281895',
      homeowner: 'Marcus Vance',
      phone: '(408) 555-0133',
      email: 'mvance@example.com',
      tenant: { name: '', phone: '' },
      streetAddress: '3112 Almaden Expy, San Jose, CA 95118',
      assignedCity: 'San Jose',
      state: 'CA',
      zip: '95118',
      company: 'ARS — Atlas Trillio (AT-CA-04)',
      contractorId: 'AT-CA-04',
      jobType: 'Mechanical (HVAC) Final',
      permitsUploaded: ['Mechanical Permit', 'CF3R HERS Report'],
      permitNumber: '2026-044912-ME',
      authCode: '',
      requirement: 'Attic Access · Ladder: Homeowner',
      permitStatus: 'Issued',
      hersStatus: 'Completed',
      mailingStatus: 'Emailed',
      inspectionStatus: 'Pending',
      tagName: '3RD CALL · CERT MAIL WATCH',
      numberOfCalls: 2,
      queueStatus: '2nd Call',
      isDuplicateAccount: false,
      priorFailedAccountId: '',
      hasQrPermit: true,
      decodedQrUrl: '',
      runnerOnPermit: 'ipermitpro',
      airtableLogin: 'ipermitpro',
      lastNoteDate: '12/20/2026',
      lastNote: '2 prior calls — VM left twice. Next unsuccessful attempt hits Call #3 -> flag Certified Mail escalation.',
      scheduledDate: '',
      callNote: '',
      textlineSent: false,
      claimedById: '',
      claimedByName: '',
      claimedAt: 0,
      completedById: '',
      completedByName: '',
      completedAt: 0,
      handlingSec: 0,
      updatedAt: 0,
      isArsFeatured: true
    }
  ];

  /**
   * 1. Automated City/County & Jurisdiction Identifier from Homeowner Address
   */
  function resolveJurisdictionFromAddress(address, cityHint, stateHint, zipHint, jobType) {
    var addr = String(address || '').trim();
    var cHint = String(cityHint || '').trim();
    var sHint = String(stateHint || '').trim().toUpperCase();
    var zHint = String(zipHint || '').trim();

    // Extract State + ZIP from address string if missing
    var stZipMatch = addr.match(/,\s*([A-Z]{2})(?:\s+(\d{5})(?:-\d{4})?)?\b/i);
    if (!sHint && stZipMatch && stZipMatch[1]) sHint = stZipMatch[1].toUpperCase();
    if (!zHint && stZipMatch && stZipMatch[2]) zHint = stZipMatch[2];
    if (!zHint) {
      var anyZip = addr.match(/\b(\d{5})(?:-\d{4})?\b/);
      if (anyZip) zHint = anyZip[1];
    }

    // Extract City from "Street, City, ST ZIP" if cityHint missing
    var extractedCity = cHint;
    if (!extractedCity && addr) {
      var parts = addr.split(',').map(function (p) { return p.trim(); }).filter(Boolean);
      if (parts.length >= 2) {
        var cand = parts[parts.length - 2];
        if (cand && !/^\d/.test(cand) && cand.length > 2) extractedCity = cand;
      }
    }
    var cityClean = String(extractedCity || '').replace(/^county of\s+/i, '').replace(/-downtown$/i, '').replace(/-riverside$/i, '').trim();
    var cityLower = cityClean.toLowerCase();
    var assignedLower = cHint.toLowerCase();

    var county = '';
    var jType = 'Incorporated City';
    var confidence = 'Auto-Matched (Address/ZIP)';

    if (/state of (california|sacramento)|mobile home|\bhcd\b/i.test(assignedLower)) {
      jType = 'State Agency (HCD)';
      county = 'Statewide Mobile Home (HCD)';
      sHint = sHint || 'CA';
    } else if (/^county of\b/i.test(assignedLower)) {
      jType = 'Unincorporated County';
      county = cityClean ? (cityClean + ' County') : cHint;
    }

    if (CITY_COUNTY_MAP[cityLower]) {
      var hit = CITY_COUNTY_MAP[cityLower];
      if (!county) county = hit.county;
      if (!sHint) sHint = hit.state;
      if (jType === 'Incorporated City' && !/^county of\b/i.test(assignedLower)) {
        jType = hit.type;
      }
    } else if (zHint && ZIP_PREFIX_COUNTY[zHint.slice(0, 3)]) {
      var zHit = ZIP_PREFIX_COUNTY[zHint.slice(0, 3)];
      if (!county) county = zHit.county;
      if (!sHint) sHint = zHit.state;
      confidence = 'ZIP Prefix Match';
    } else if (!county) {
      county = sHint ? (sHint + ' County (Verify)') : 'Verify County';
      confidence = 'Address Heuristic';
    }

    // WA L&I State Agency normalization for WA Electrical / Combo permits
    var isWaElectricalCombo = (sHint === 'WA') && /\b(electrical|combo|mobile\s*home|l&i)\b/i.test(String(jobType || ''));
    var airtableLookupKey = '';
    if (jType === 'State Agency (HCD)') {
      airtableLookupKey = 'CA HCD (Mobile Home)';
    } else if (/^county of\b/i.test(assignedLower)) {
      airtableLookupKey = cHint + (sHint ? (', ' + sHint) : '');
    } else if (cityClean && sHint) {
      airtableLookupKey = cityClean + ', ' + sHint;
    } else {
      airtableLookupKey = cHint || (sHint || 'Unmatched');
    }

    return {
      city: cityClean || cHint || 'Unknown City',
      county: county,
      state: sHint || 'CA',
      zip: zHint || '',
      jurisdictionType: isWaElectricalCombo ? (jType + ' + State Agency (WA L&I)') : jType,
      airtableLookupKey: airtableLookupKey,
      secondaryLookupKey: isWaElectricalCombo ? 'Washington' : '',
      confidence: confidence,
      overridden: false
    };
  }

  /**
   * 2. Automated Final Scheduling Portal Site Resolver (Airtable Blue Book + Curated Rules)
   */
  function resolveFinalSchedulingPortal(jurisdictionObj, job, codebook) {
    var j = jurisdictionObj || {};
    var lookupKey = String(j.airtableLookupKey || '').trim().toLowerCase();
    var secondaryKey = String(j.secondaryLookupKey || '').trim().toLowerCase();
    var cityOnly = String(j.city || '').trim().toLowerCase();
    var assignedLower = String((job && job.assignedCity) || '').trim().toLowerCase();
    var cbCities = (codebook && Array.isArray(codebook.cities)) ? codebook.cities : [];

    // 1. Try Live Airtable / Codebook City Guide match first
    var matchedAt = null;
    for (var i = 0; i < cbCities.length; i++) {
      var rec = cbCities[i];
      if (!rec || !rec.city) continue;
      var rc = String(rec.city).trim().toLowerCase();
      if (rc === lookupKey || (cityOnly && rc.indexOf(cityOnly) !== -1 && (!j.state || rc.indexOf(j.state.toLowerCase()) !== -1 || String(rec.state || '').toLowerCase() === j.state.toLowerCase()))) {
        matchedAt = rec;
        break;
      }
    }

    // 2. Match Curated Portal Intelligence
    var curated = CURATED_SCHEDULING_PORTALS[lookupKey] ||
      CURATED_SCHEDULING_PORTALS[assignedLower + (j.state ? (', ' + j.state.toLowerCase()) : '')] ||
      CURATED_SCHEDULING_PORTALS[cityOnly + (j.state ? (', ' + j.state.toLowerCase()) : '')] ||
      null;
    var secondaryPortal = secondaryKey ? (CURATED_SCHEDULING_PORTALS[secondaryKey] || null) : null;

    // Extract first https URL from Airtable record if present
    var atUrl = '';
    if (matchedAt) {
      var rawUrlField = String(matchedAt.portalUrl || matchedAt.url || matchedAt.website || '').trim();
      var urlMatch = (rawUrlField + ' ' + String(matchedAt.notes || '') + ' ' + String(matchedAt.inspectionInfo || '')).match(/https?:\/\/[^\s"'<>]+/i);
      if (urlMatch) atUrl = urlMatch[0].replace(/[),.;]+$/, '');
    }

    var directUrl = atUrl || (curated && curated.directScheduleUrl) || (job && job.decodedQrUrl) || '';
    var siteName = (curated && curated.siteName) ||
      (matchedAt && matchedAt.city ? (matchedAt.city + ' — Final Inspection Scheduling') : ((j.city || 'Municipality') + ', ' + (j.state || '') + ' Permit Portal'));

    var method = (curated && curated.schedulingMethod) || 'Online Portal (Runner Login)';
    if (matchedAt && matchedAt.channel && !curated) {
      var ch = String(matchedAt.channel).toLowerCase();
      if (ch.indexOf('email') !== -1) method = 'Email / Planner Escalation';
      else if (ch.indexOf('phone') !== -1 || ch.indexOf('ivr') !== -1) method = 'Call Inspector / IVR';
      else if (ch.indexOf('voice') !== -1) method = 'Voicemail Scheduling';
      else if (ch.indexOf('form') !== -1) method = 'Online Request Form';
      else method = 'Online Portal (Runner Login)';
    }

    // Contractor Ladder & Callback policy
    var companyStr = String((job && job.company) || '');
    var reqStr = String((job && job.requirement) || '');
    var ladderByContractor = /\b(contractor\s+ladder|contractor\s+provides|ladder:\s*yes)\b/i.test(reqStr + ' ' + String((matchedAt && matchedAt.ladderRule) || ''));

    return {
      jurisdiction: j.airtableLookupKey || ((j.city || '') + (j.state ? (', ' + j.state) : '')),
      matchedAirtableRecord: matchedAt,
      finalSchedulingSite: {
        siteName: siteName,
        schedulingMethod: method,
        directScheduleUrl: directUrl,
        fallbackContact: (curated && curated.fallbackContact) || (matchedAt && matchedAt.phone) || '',
        sourceGuideline: matchedAt ? ('Airtable Live Blue Book — ' + matchedAt.city) : ((curated && curated.sourceGuideline) || 'Auto-Resolved Jurisdiction Guide'),
        secondaryPortal: secondaryPortal ? {
          siteName: secondaryPortal.siteName,
          schedulingMethod: secondaryPortal.schedulingMethod,
          directScheduleUrl: secondaryPortal.directScheduleUrl,
          specialRule: secondaryPortal.specialRule
        } : null
      },
      contractorRequired: Boolean((matchedAt && matchedAt.contractorOnsiteRequired) || (curated && curated.contractorRequired)),
      ladderProvidedByContractor: ladderByContractor,
      advanceNoticeLabel: (curated && curated.advanceNoticeLabel) || (matchedAt && matchedAt.advanceLimitDays ? ('Up to ' + matchedAt.advanceLimitDays + ' days') : '7 days recommended'),
      docsRequired: (curated && curated.docsRequired) || (/\b(electrical|combo)\b/i.test(String((job && job.jobType) || '')) ? 'Printed Electrical & Mechanical Permits' : 'Printed Permit PDF' + (job && job.hersStatus ? ' + CF3R HERS' : '')),
      correctionPhotosAccepted: Boolean(curated && curated.correctionPhotosAccepted),
      runnerOnPermit: String((job && job.runnerOnPermit) || (curated && curated.runnerOnPermit) || (job && job.permitAssignee) || 'ipermitpro'),
      airtableLogin: String((job && job.airtableLogin) || (curated && curated.airtableLogin) || 'ipermitpro'),
      portalOutageNotice: (curated && curated.portalOutageNotice) || '',
      specialRule: (curated && curated.specialRule) || (matchedAt && matchedAt.notes ? String(matchedAt.notes).slice(0, 220) : ''),
      callbackNumber: '855-742-8171',
      contractorName: companyStr || 'ARS'
    };
  }

  /**
   * 3. Batch IPP (.xlsx / .csv / TSV) Importer with East Division / Nevada & Riverside Exclusion Guardrails
   */
  function parseIppBatchMatrix(matrix, sourceName) {
    var cleanMatrix = (Array.isArray(matrix) ? matrix : []).map(function (row) {
      return (Array.isArray(row) ? row : []).map(function (c) { return String(c == null ? '' : c).trim(); });
    }).filter(function (row) {
      return row.some(function (c) { return c.length > 0; });
    });
    if (!cleanMatrix.length) return { rows: [], warnings: [], excludedCount: 0, sourceName: sourceName || '' };

    var firstCols = cleanMatrix[0];
    var hasHeader = firstCols.some(function (c) {
      return /^(job\s*#?|job\s*number|address|street|homeowner|homowner|company|contractor|state|calls|assigned\s*city)/i.test(c);
    });
    var headers = hasHeader
      ? firstCols.map(function (h) { return h.toLowerCase().trim(); })
      : ['job #', 'address', 'state', 'date', 'company', 'job type', 'homeowner', 'calls', 'tags'];
    var dataRows = hasHeader ? cleanMatrix.slice(1) : cleanMatrix;

    function pick(obj, keys) {
      for (var i = 0; i < keys.length; i++) {
        if (obj[keys[i]] !== undefined && String(obj[keys[i]]).trim() !== '') return String(obj[keys[i]]).trim();
      }
      return '';
    }

    var parsedRows = [];
    var warnings = [];
    dataRows.forEach(function (cols, idx) {
      if (!cols.some(Boolean)) return;
      var rec = {};
      headers.forEach(function (h, i) { rec[h] = cols[i] !== undefined ? cols[i] : ''; });

      var jobNumber = pick(rec, ['job #', 'job#', 'job number', 'jobnumber', 'job id', 'jobid', 'id']) || cols[0] || '';
      jobNumber = jobNumber.replace(/^#/, '').trim();
      if (!jobNumber) return;

      var address = pick(rec, ['street address', 'address', 'property address', 'site address']) || '';
      var city = pick(rec, ['assigned city', 'city', 'municipality']) || '';
      var state = pick(rec, ['state', 'st']) || '';
      var company = pick(rec, ['company', 'company name', 'contractor', 'account']) || 'ARS';
      var jobType = pick(rec, ['job type', 'type', 'trade', 'scope']) || 'Mechanical (HVAC)';
      var homeowner = pick(rec, ['homeowner', 'homowner', 'homeowner name', 'customer', 'client']) || '';
      var phone = pick(rec, ['phone', 'phone #', 'homeowner phone', 'contact']) || '';
      var email = pick(rec, ['email', 'homeowner email']) || '';
      var callsRaw = pick(rec, ['calls', 'number of calls', 'call count', 'attempts']) || '0';
      var callsNum = parseInt(callsRaw, 10);
      if (!Number.isFinite(callsNum) || callsNum < 0) callsNum = 0;
      var tags = pick(rec, ['tags', 'tag name', 'tag', 'notes']) || '';
      var permitNum = pick(rec, ['permit #', 'permit number', 'permit']) || '';
      var authCode = pick(rec, ['auth code', 'access code', 'pin']) || '';

      var fullAddr = address;
      if (state && fullAddr && fullAddr.toUpperCase().indexOf(', ' + state.toUpperCase()) === -1) {
        fullAddr = fullAddr + (city && fullAddr.toLowerCase().indexOf(city.toLowerCase()) === -1 ? (', ' + city) : '') + ', ' + state.toUpperCase();
      }
      var jur = resolveJurisdictionFromAddress(fullAddr, city, state, '', jobType);

      // Auto-Exclusion Guardrails: East Division / Nevada (Juvie) & Riverside (Dedicated Specialist)
      var hayCheck = (fullAddr + ' ' + city + ' ' + state + ' ' + company + ' ' + tags + ' ' + jur.county).toLowerCase();
      var exclusionReason = '';
      if (/\b(nv|nevada|las vegas|henderson|reno|east division)\b/i.test(hayCheck)) {
        exclusionReason = 'East Division / Nevada (Assigned to Juvie)';
      } else if (/\briverside\b/i.test(hayCheck)) {
        exclusionReason = 'Riverside Territory (Dedicated Specialist)';
      }
      if (exclusionReason) {
        warnings.push({ rowIndex: idx + 1, jobNumber: jobNumber, homeowner: homeowner || 'Unknown', reason: exclusionReason });
      }

      parsedRows.push({
        id: 'fi-ob-' + jobNumber.replace(/[^a-zA-Z0-9_-]/g, ''),
        jobNumber: jobNumber,
        streetAddress: fullAddr || address,
        assignedCity: city || jur.city,
        state: jur.state,
        zip: jur.zip,
        detectedJurisdiction: jur,
        homeowner: homeowner,
        phone: phone,
        email: email,
        company: company,
        jobType: jobType,
        permitNumber: permitNum,
        authCode: authCode,
        tagName: tags,
        numberOfCalls: callsNum,
        queueStatus: callsNum >= 3 ? 'Certified Mail' : (callsNum === 0 ? 'Queued' : (callsNum === 1 ? '2nd Call' : '3rd Call')),
        exclusionReason: exclusionReason
      });
    });

    // Sort 0-Call priority first
    parsedRows.sort(function (a, b) {
      return (Number(a.numberOfCalls || 0) - Number(b.numberOfCalls || 0));
    });

    return {
      rows: parsedRows,
      warnings: warnings,
      excludedCount: warnings.length,
      sourceName: sourceName || ''
    };
  }

  function parseCsvOrTsvToMatrix(rawText) {
    var text = String(rawText || '').replace(/^\uFEFF/, '');
    if (!text.trim()) return [];
    var firstLine = text.split(/\r?\n/)[0] || '';
    if (firstLine.indexOf('\t') !== -1) {
      return text.split(/\r?\n/).filter(function (l) { return l.trim().length > 0; }).map(function (l) {
        return l.split('\t').map(function (c) { return c.trim().replace(/^"|"$/g, ''); });
      });
    }
    // Full RFC-4180 CSV parser (handles quoted commas and embedded newlines)
    var rows = [];
    var row = [];
    var cur = '';
    var inQ = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (inQ) {
        if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cur += ch;
      } else if (ch === '"') {
        inQ = true;
      } else if (ch === ',') {
        row.push(cur.trim());
        cur = '';
      } else if (ch === '\r') {
        continue;
      } else if (ch === '\n') {
        row.push(cur.trim());
        if (row.some(Boolean)) rows.push(row);
        row = [];
        cur = '';
      } else {
        cur += ch;
      }
    }
    row.push(cur.trim());
    if (row.some(Boolean)) rows.push(row);
    return rows;
  }

  function parseIpBatchText(rawText, sourceName) {
    var matrix = parseCsvOrTsvToMatrix(rawText);
    return parseIppBatchMatrix(matrix, sourceName || 'Pasted IPP Text');
  }

  function parseIppBatchFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file) {
        reject(new Error('No file selected.'));
        return;
      }
      var name = String(file.name || 'upload');
      var isExcel = /\.(xlsx|xls|xlsm|ods)$/i.test(name);
      var reader = new FileReader();
      reader.onerror = function () {
        reject(new Error('Could not read file "' + name + '".'));
      };
      if (isExcel) {
        reader.onload = function (ev) {
          try {
            if (!global.XLSX || !global.XLSX.read) {
              reject(new Error('Excel (.xlsx) parser is still loading — please wait a second and retry or upload as .csv.'));
              return;
            }
            var data = new Uint8Array(ev.target.result);
            var wb = global.XLSX.read(data, { type: 'array' });
            var firstSheetName = wb.SheetNames && wb.SheetNames[0];
            if (!firstSheetName) {
              reject(new Error('Workbook "' + name + '" has no sheets.'));
              return;
            }
            var sheet = wb.Sheets[firstSheetName];
            var matrix = global.XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' });
            resolve(parseIppBatchMatrix(matrix, name + ' (' + firstSheetName + ')'));
          } catch (err) {
            reject(new Error('Failed to parse Excel workbook: ' + ((err && err.message) || 'Unknown error')));
          }
        };
        reader.readAsArrayBuffer(file);
      } else {
        reader.onload = function (ev) {
          try {
            var txt = String((ev && ev.target && ev.target.result) || '');
            resolve(parseIpBatchText(txt, name));
          } catch (err) {
            reject(new Error('Failed to parse CSV file: ' + ((err && err.message) || 'Unknown error')));
          }
        };
        reader.readAsText(file);
      }
    });
  }

  /**
   * 4. Direct Client-Side QR Code Decoder (BarcodeDetector API + jsQR canvas fallback)
   */
  function decodeQrFromImageSource(blobOrFile) {
    return new Promise(function (resolve) {
      if (!blobOrFile) {
        resolve({ ok: false, error: 'No image supplied.' });
        return;
      }

      function runCanvasFallback(imgEl) {
        try {
          var canvas = document.createElement('canvas');
          var w = imgEl.naturalWidth || imgEl.width || 600;
          var h = imgEl.naturalHeight || imgEl.height || 600;
          var maxDim = 1400;
          if (w > maxDim || h > maxDim) {
            var scale = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * scale);
            h = Math.round(h * scale);
          }
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(imgEl, 0, 0, w, h);
          var imgData = ctx.getImageData(0, 0, w, h);
          if (typeof global.jsQR === 'function') {
            var code = global.jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: 'attemptBoth' });
            if (code && code.data) {
              resolve({ ok: true, value: String(code.data).trim(), engine: 'jsQR' });
              return;
            }
          }
          resolve({ ok: false, error: 'No QR code detected in image. Try cropping closer to the QR square and paste again (Ctrl+V).' });
        } catch (err) {
          resolve({ ok: false, error: (err && err.message) || 'QR canvas decode failed.' });
        }
      }

      var objUrl = URL.createObjectURL(blobOrFile);
      var img = new Image();
      img.onload = function () {
        if (typeof global.BarcodeDetector === 'function') {
          try {
            var det = new global.BarcodeDetector({ formats: ['qr_code'] });
            det.detect(img).then(function (codes) {
              URL.revokeObjectURL(objUrl);
              if (codes && codes.length && codes[0].rawValue) {
                resolve({ ok: true, value: String(codes[0].rawValue).trim(), engine: 'BarcodeDetector' });
              } else {
                runCanvasFallback(img);
              }
            }).catch(function () {
              URL.revokeObjectURL(objUrl);
              runCanvasFallback(img);
            });
            return;
          } catch (e) {
            // Fall through to jsQR
          }
        }
        URL.revokeObjectURL(objUrl);
        runCanvasFallback(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(objUrl);
        resolve({ ok: false, error: 'Could not read image file. Paste a screenshot (Ctrl+V) or upload PNG/JPG.' });
      };
      img.src = objUrl;
    });
  }

  /**
   * 5. Voicemail Script & Standardized IP Notation Generator
   */
  function buildVoicemailScript(agentName, contractorName, job) {
    var agent = String(agentName || 'your permit coordinator').trim();
    var contractor = String(contractorName || (job && job.company) || 'your installation contractor').replace(/\s*\([^)]*\)\s*/g, '').trim() || 'your contractor';
    var ho = String((job && job.homeowner) || 'there').trim();
    var addr = String((job && job.streetAddress) || 'your property').trim();
    return 'Hi ' + ho + ', this is ' + agent + ' calling on behalf of ' + contractor + ' regarding the final city inspection for your recent installation at ' + addr + '. We have your permit ready to schedule — please give us a quick call back at 855-742-8171 so we can lock in a convenient date with the city. Again, that number is 855-742-8171. Thank you!';
  }

  function buildStandardizedIpNote(disposition, job, form) {
    var d = String(disposition || 'Voicemail Left').trim();
    var f = form || {};
    var callsNext = Math.max(1, Number((job && job.numberOfCalls) || 0) + 1);
    var dialTag = f.doubleDial ? ' (Double-Dialed)' : '';
    var ho = String((job && job.homeowner) || 'H/O').trim();
    var phone = String(f.phoneUsed || (job && job.phone) || '[PHONE]').trim();
    var schedDate = String(f.scheduledDate || '').trim() || '[DATE]';
    var gate = String(f.gateCode || '').trim() || 'NONE';
    var email = String(f.verifiedEmail || (job && job.email) || '[EMAIL]').trim();
    var ladderTxt = f.ladderConfirmed ? 'LADDER CONFIRMED' : 'NO LADDER NEEDED';
    var permitTxt = f.queuePermitEmail ? ('WILL EMAIL PERMITS TO ' + email) : 'PRINTED PERMITS CONFIRMED ON-SITE';
    var confTxt = f.confirmChannel === 'Email' ? ('EMAIL CONF - ' + email) : ('SMS CONF - ' + phone);
    var extra = String(f.customNote || '').trim();

    if (d === 'Scheduled') {
      return 'ARS OUTBOUND (CALL #' + callsNext + ') — SPOKE W/ ' + ho.toUpperCase() + (f.isTenant && f.tenantName ? (' / TENANT ' + f.tenantName.toUpperCase()) : '') + ' (' + phone + '). FINAL INSPECTION SCHEDULED FOR ' + schedDate + ' (WHOLE-DAY WINDOW 9:00 AM–3:00 PM). ' + ladderTxt + ', GATE CODE: ' + gate.toUpperCase() + ', ' + permitTxt + ', ' + confTxt + '.' + (extra ? (' NOTE: ' + extra) : '');
    }
    if (d === 'Voicemail Left') {
      var certFlag = callsNext >= 3 ? ' [3RD CALL REACHED — FLAG FOR CERTIFIED MAIL ESCALATION]' : '';
      return 'ARS OUTBOUND CALL #' + callsNext + dialTag + ' — CALLED H/O (' + phone + ') TO SCHEDULE FINAL INSPECTION, ROUTED TO VOICEMAIL. LEFT STANDARDIZED VM W/ CALLBACK 855-742-8171' + (f.textlineSent ? ' + SENT TEXTLINE SMS' : '') + '.' + certFlag + (extra ? (' ' + extra) : '');
    }
    if (d === 'No Voicemail Setup') {
      var certFlag2 = callsNext >= 3 ? ' [3RD CALL REACHED — FLAG FOR CERTIFIED MAIL ESCALATION]' : '';
      return 'ARS OUTBOUND CALL #' + callsNext + dialTag + ' — CALLED H/O (' + phone + '), NO ANSWER & NO VOICEMAIL BOX SET UP' + (f.textlineSent ? '. SENT TEXTLINE SMS FOLLOW-UP' : '') + '.' + certFlag2 + (extra ? (' ' + extra) : '');
    }
    if (d === 'Busy / Dropped') {
      var certFlag3 = callsNext >= 3 ? ' [3RD CALL REACHED — FLAG FOR CERTIFIED MAIL ESCALATION]' : '';
      return 'ARS OUTBOUND CALL #' + callsNext + dialTag + ' — LINE BUSY / CALL DROPPED (' + phone + '). WILL RETRY' + (f.textlineSent ? ' + SENT TEXTLINE SMS' : '') + '.' + certFlag3 + (extra ? (' ' + extra) : '');
    }
    if (d === 'Tenant Referral') {
      return 'ARS OUTBOUND CALL #' + callsNext + ' — SPOKE W/ PROPERTY OWNER ' + ho.toUpperCase() + '; RENTAL PROPERTY REFERRED TO TENANT ' + (String(f.tenantName || '[TENANT NAME]').toUpperCase()) + ' (' + (String(f.tenantPhone || '[TENANT PHONE]')) + ') FOR INSPECTION SCHEDULING.' + (extra ? (' ' + extra) : '');
    }
    if (d === 'Portal Blocked') {
      return 'ARS OUTBOUND HOLD — PORTAL BLOCKED / OUTAGE ON ' + String((job && job.assignedCity) || 'JURISDICTION').toUpperCase() + ' (PERMIT #' + String((job && job.permitNumber) || 'N/A') + '). ' + (extra || 'Awaiting portal recovery / planner email confirmation before calling H/O.');
    }
    if (d === 'Scheduled by Other') {
      return 'ARS OUTBOUND — VERIFIED ON PORTAL / IPP THAT FINAL INSPECTION WAS ALREADY SCHEDULED BY ANOTHER PARTY / CONTRACTOR (' + schedDate + '). NO FURTHER OUTBOUND CALL NEEDED.' + (extra ? (' ' + extra) : '');
    }
    return 'ARS OUTBOUND CALL #' + callsNext + ' — ' + d.toUpperCase() + (extra ? (': ' + extra) : '.');
  }

  /**
   * 6. Deterministic Local Fallback Portal Navigation Guide (instant while/if Gemini unavailable)
   */
  function buildFallbackPortalGuide(ctx) {
    var c = ctx || {};
    var city = String(c.city || 'Municipality').trim();
    var state = String(c.state || '').trim();
    var portalUrl = String(c.finalSchedulingPortalUrl || '').trim();
    var permitType = String(c.permitType || 'Final Inspection').trim();
    var isLfp = /lake forest park/i.test(city);
    var isWaCombo = state === 'WA' && /\b(electrical|combo)\b/i.test(permitType);

    if (isLfp) {
      return {
        usedGemini: false,
        source: 'Blue Book Playbook',
        steps: [
          'Open the CivicPlus Permit Center link (' + (portalUrl || 'cityoflfp.gov/161/Permits') + ') — note legacy Lake Forest Park portal has an outage alert since 2025-08-05.',
          'Sign in using the Airtable Runner Login (statecitypermit24) — check if Permit Runner "jwalker" requires login reconciliation.',
          'Search by Permit # (260-0610) first; if no match, search by street number + name ONLY (strip city, state, and commas).',
          'Verify Permit Status is strictly "Issued" (fee receipts cannot be scheduled), then select "Schedule Inspection" -> "Final Mechanical".',
          'For the Electrical portion of a WA Combo permit, open WA L&I (secure.lni.wa.gov/epis/) and schedule using Permit # + Access/Auth Code.',
          'If CivicPlus rejects scheduling, email planner@cityoflfp.gov with Job #, Permit #, Address, and 2 homeowner availability windows.'
        ],
        searchTips: [
          'Strip city name, ZIP, and commas when running address lookups (e.g. search "4728 NE Shore").',
          'Try Parcel # lookup if street directionals ("NE", "SW") fail to match.',
          'Verify Runner vs. Airtable Login mismatch before assuming permit is missing.'
        ],
        caveats: [
          'Permit MUST be Issued — payment receipts are not schedulable permits.',
          'Do not dial the homeowner until available portal dates are confirmed.'
        ]
      };
    }

    var steps = [
      'Launch the Auto-Identified Final Scheduling Portal (' + (portalUrl || (city + ' Permit Portal')) + ').',
      'Sign in with the Airtable Blue Book Runner Login (or choose Guest / Search Permits if no login is required).',
      'Search using Permit # first; if blank or no hit, search by street number + root street name (strip commas, city, and unit/apt).',
      'Confirm Permit Status is "Issued" (not Pending/Receipt), open the Inspections tab, and click "Schedule / Request Inspection".',
      'Choose "' + permitType + '", check earliest open dates (honoring Blue Book advance notice window), and hold dates ready before dialing H/O.'
    ];
    if (isWaCombo) {
      steps.push('WA Electrical / Combo Check: Schedule the Electrical final separately on WA L&I (secure.lni.wa.gov/epis/) using the Permit # and Auth Code.');
    }

    return {
      usedGemini: false,
      source: 'Blue Book Playbook',
      steps: steps,
      searchTips: [
        'Address Stripping Rule: Drop city, state, ZIP, and commas (e.g. "18810 Highland Valley").',
        'Parcel Fallback: If address fails, locate Parcel / APN from county assessor and search by APN.',
        'Check Runner vs. Airtable Login mismatch if the "Schedule" button is hidden.'
      ],
      caveats: [
        'Confirm Permit is Issued (receipts are not valid permits) and HERS/CF3R is cleared if HVAC in CA.',
        'Verify Portal dates BEFORE dialing homeowner so you can lock a real slot on the first call.'
      ]
    };
  }

  Solari.ArsOutbound = {
    FEATURED_QA_JOBS: ARS_FEATURED_QA_JOBS,
    CITY_COUNTY_MAP: CITY_COUNTY_MAP,
    CURATED_SCHEDULING_PORTALS: CURATED_SCHEDULING_PORTALS,
    resolveJurisdictionFromAddress: resolveJurisdictionFromAddress,
    resolveFinalSchedulingPortal: resolveFinalSchedulingPortal,
    parseIpBatchText: parseIpBatchText,
    parseIppBatchMatrix: parseIppBatchMatrix,
    parseIppBatchFile: parseIppBatchFile,
    decodeQrFromImageSource: decodeQrFromImageSource,
    buildVoicemailScript: buildVoicemailScript,
    buildStandardizedIpNote: buildStandardizedIpNote,
    buildFallbackPortalGuide: buildFallbackPortalGuide
  };
})(window);
