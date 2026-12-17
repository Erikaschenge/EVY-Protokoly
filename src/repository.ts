import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteField,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type Firestore,
} from 'firebase/firestore';
import { deleteObject, listAll, ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, ensureFirebaseReady, fileStorage } from './firebase';
import { errorCode } from './lib/errors';
import { categoryApprover } from './lib/categories';
import { DEFAULT_CATALOG, setCatalog, validateCatalog } from './lib/catalog';
import { now, uid } from './lib/ids';
import { performersOf, rollSpotCheck, summarize } from './lib/protocolLogic';
import { write } from './lib/saveTracker';
import { queuePhotos, removeQueuedFor } from './services/uploadQueue';
import { seedTemplates } from './templates';
import type {
  AppUser,
  Answer,
  Finding,
  FindingHistoryEntry,
  FindingPhotoField,
  FindingStatus,
  PersonRef,
  ProtocolCategory,
  ProtocolHistoryEntry,
  ProtocolInstance,
  ProtocolPackage,
  Signature,
  Template,
  Trainset,
  TemplateVersion,
  TravelerInstance,
  TravelerRowState,
  TravelerTemplate,
  TrainsetMeta,
  VehicleCatalog,
  WorkGroup,
} from './types';

export { uid };

// ---------------------------------------------------------------- pomocné funkcie

async function ready(): Promise<Firestore> {
  await ensureFirebaseReady();
  return db!;
}

const stripUndefined = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

async function deleteStorageUrl(url: string) {
  if (!fileStorage || !/^https?:\/\//.test(url)) return;
  try {
    await deleteObject(ref(fileStorage, url));
  } catch (error) {
    if (errorCode(error) !== 'storage/object-not-found') console.warn('Súbor sa nepodarilo odstrániť', url, error);
  }
}

async function deleteStorageFolder(path: string, filter: (name: string) => boolean = () => true) {
  if (!fileStorage) return;
  try {
    const listing = await listAll(ref(fileStorage, path));
    await Promise.all(listing.items.filter((x) => filter(x.name)).map((x) => deleteObject(x).catch(() => undefined)));
  } catch (error) {
    console.warn('Priečinok sa nepodarilo vyčistiť', path, error);
  }
}

async function deleteDocs(d: Firestore, refs: DocumentReference[]) {
  for (let i = 0; i < refs.length; i += 450) {
    const batch = writeBatch(d);
    refs.slice(i, i + 450).forEach((r) => batch.delete(r));
    await write(batch.commit());
  }
}

/** Nahrá obrázky vložené ako data: URL a nahradí ich adresou súboru (len pre šablóny). */
async function externalizeImages<T>(value: T, folder: string): Promise<T> {
  const visit = async (v: unknown): Promise<unknown> => {
    if (typeof v === 'string' && v.startsWith('data:')) {
      if (!fileStorage) throw new Error('Firebase Storage nie je dostupný.');
      const blob = await (await fetch(v)).blob();
      const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
      const objectRef = ref(fileStorage, `${folder}/${uid()}.${ext}`);
      await uploadBytes(objectRef, blob, { contentType: blob.type });
      return getDownloadURL(objectRef);
    }
    if (Array.isArray(v)) return Promise.all(v.map(visit));
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) out[k] = await visit(x);
      return out;
    }
    return v;
  };
  return (await visit(value)) as T;
}

// ---------------------------------------------------------------- šablóny

const templateRef = (d: Firestore, id: string) => doc(d, 'templates', id);

/** História verzií odstránenej šablóny (ak sa nedá načítať, napr. bez pravidiel v0.12, šablóna sa aj tak odstráni). */
async function removeVersions(d: Firestore, ids: string[]) {
  try {
    const refs: DocumentReference[] = [];
    for (const id of ids) refs.push(...(await getDocs(collection(d, 'templates', id, 'versions'))).docs.map((x) => doc(d, 'templates', id, 'versions', x.id)));
    await deleteDocs(d, refs);
  } catch (error) {
    console.warn('Históriu verzií sa nepodarilo odstrániť', error);
  }
}

export const templateRepo = {
  async list(): Promise<Template[]> {
    const d = await ready();
    const snap = await getDocs(collection(d, 'templates'));
    const items = snap.docs.map((x) => ({ ...(x.data() as Template), id: x.id }));
    if (items.length) return items.sort((a, b) => a.name.localeCompare(b.name, 'sk'));
    // Ukážkové šablóny sa vložia len raz – po zmazaní všetkých šablón sa už nevrátia.
    const marker = doc(d, 'system', 'seed');
    if ((await getDoc(marker)).exists()) return [];
    const batch = writeBatch(d);
    seedTemplates.forEach((t) => batch.set(templateRef(d, t.id), stripUndefined(t)));
    batch.set(marker, { templatesSeededAt: now() });
    await write(batch.commit());
    return [...seedTemplates];
  },
  async get(id: string): Promise<Template | undefined> {
    const d = await ready();
    const snap = await getDoc(templateRef(d, id));
    return snap.exists() ? { ...(snap.data() as Template), id } : undefined;
  },
  async save(item: Template, user?: string): Promise<Template> {
    const d = await ready();
    const prepared = await externalizeImages({ ...item, updatedAt: now(), updatedBy: user || item.updatedBy }, `templates/${item.id}`);
    await write(setDoc(templateRef(d, item.id), stripUndefined(prepared)));
    return prepared;
  },
  async remove(id: string) {
    const d = await ready();
    // Obrázky šablóny sa zámerne nemažú: odkazujú na ne kópie šablóny v existujúcich protokoloch.
    await write(writeBatch(d).delete(templateRef(d, id)).commit());
    await removeVersions(d, [id]);
  },
  /** Hromadné odstránenie šablón (po dávkach); protokoly v súpravách majú vlastnú kópiu šablóny a ostanú. */
  async removeMany(ids: string[]) {
    const d = await ready();
    for (let i = 0; i < ids.length; i += 400) {
      const batch = writeBatch(d);
      for (const id of ids.slice(i, i + 400)) batch.delete(templateRef(d, id));
      await write(batch.commit());
    }
    await removeVersions(d, ids);
  },
  /**
   * Nová verzia aktívnej šablóny: predchádzajúca podoba sa uloží do histórie (templates/{id}/versions)
   * a šablóna sa prepíše novou verziou – jedným zápisom.
   */
  async saveNewVersion(previous: Template, next: Template, user?: string): Promise<Template> {
    const d = await ready();
    const stamp = now();
    const prepared = await externalizeImages({ ...next, updatedAt: stamp, updatedBy: user || next.updatedBy }, `templates/${next.id}`);
    const old: TemplateVersion = {
      id: `v${previous.version}-${Date.now()}`,
      version: previous.version,
      savedAt: previous.updatedAt,
      savedBy: previous.updatedBy,
      changeNote: previous.changeNote,
      replacedAt: stamp,
      template: previous,
    };
    const batch = writeBatch(d);
    batch.set(doc(d, 'templates', next.id, 'versions', old.id), stripUndefined(old));
    batch.set(templateRef(d, next.id), stripUndefined(prepared));
    await write(batch.commit());
    return prepared;
  },
  /** Predchádzajúce verzie šablóny, najnovšie prvé. */
  async versions(id: string): Promise<TemplateVersion[]> {
    const d = await ready();
    const snap = await getDocs(collection(d, 'templates', id, 'versions'));
    return snap.docs.map((x) => ({ ...(x.data() as TemplateVersion), id: x.id })).sort((a, b) => b.replacedAt.localeCompare(a.replacedAt));
  },
  /** Nezačaté protokoly v súpravách, ktoré používajú túto šablónu (kandidáti na prechod na novú verziu). */
  async unstartedProtocols(templateId: string): Promise<{ trainsetId: string; protocolId: string }[]> {
    const sets = await trainsetRepo.list();
    return sets.flatMap((s) =>
      Object.values(s.protocolIndex)
        .filter((p) => p.templateId === templateId && p.status === 'not_started')
        .map((p) => ({ trainsetId: s.id, protocolId: p.id })),
    );
  },
  async duplicate(item: Template, user?: string): Promise<Template> {
    const copy: Template = {
      ...item,
      id: uid(),
      code: `${item.code}-COPY`,
      name: `${item.name} – kópia`,
      status: 'draft',
      version: '1',
      changeNote: undefined,
      updatedAt: now(),
      fields: item.fields.map((f) => ({ ...f, id: uid() })),
    };
    return this.save(copy, user);
  },
};

// ---------------------------------------------------------------- balíky

export const packageRepo = {
  async list(): Promise<ProtocolPackage[]> {
    const d = await ready();
    const snap = await getDocs(collection(d, 'protocolPackages'));
    return snap.docs.map((x) => ({ ...(x.data() as ProtocolPackage), id: x.id })).sort((a, b) => a.name.localeCompare(b.name, 'sk'));
  },
  async get(id: string): Promise<ProtocolPackage | undefined> {
    const d = await ready();
    const snap = await getDoc(doc(d, 'protocolPackages', id));
    return snap.exists() ? { ...(snap.data() as ProtocolPackage), id } : undefined;
  },
  async save(item: ProtocolPackage) {
    const d = await ready();
    await write(setDoc(doc(d, 'protocolPackages', item.id), stripUndefined({ ...item, updatedAt: now() })));
  },
  async remove(id: string) {
    const d = await ready();
    await write(writeBatch(d).delete(doc(d, 'protocolPackages', id)).commit());
  },
};

// ---------------------------------------------------------------- protokoly

const trainsetRef = (d: Firestore, id: string) => doc(d, 'trainsets', id);
const protocolRef = (d: Firestore, sid: string, pid: string) => doc(d, 'trainsets', sid, 'protocols', pid);
export const protocolDocPath = (sid: string, pid: string) => `trainsets/${sid}/protocols/${pid}`;

type RawProtocol = Omit<ProtocolInstance, 'answers'> & { answers?: Answer[] | Record<string, Partial<Answer>> };

function normalizeProtocol(raw: RawProtocol, trainsetId: string): ProtocolInstance {
  const answers: Record<string, Answer> = {};
  if (Array.isArray(raw.answers)) {
    for (const a of raw.answers) answers[a.fieldId] = a;
  } else {
    for (const [key, a] of Object.entries(raw.answers || {})) answers[key] = { updatedAt: '', ...a, fieldId: key };
  }
  return {
    ...raw,
    trainsetId,
    templateSnapshot: raw.templateSnapshot ?? null,
    order: raw.order ?? 0,
    answers,
    history: raw.history || [],
    measuringDevices: raw.measuringDevices || [],
    protocolNumber: raw.protocolNumber || '',
    reportNumber: raw.reportNumber || '',
    protocolType: raw.protocolType || 'Vstupný',
  };
}

/** Voľby nového protokolu: kategória (druh) a opakovaná skúška. */
export type NewProtocolOptions = {
  category?: ProtocolCategory;
  repeatOf?: string;
  /** Číslo protokolu a hlásenia (z vozidla súpravy, pri opakovaní z pôvodného protokolu) */
  numbers?: { protocolNumber?: string; reportNumber?: string };
};

/** Číslo protokolu a hlásenia vozidla súpravy (protokoly celej jednotky ich nemajú – zadá ich PM v protokole). */
export const vehicleNumbers = (set: Pick<Trainset, 'vehicles'>, vehicleId: string | undefined) => {
  const v = vehicleId ? set.vehicles.find((x) => x.id === vehicleId) : undefined;
  return { protocolNumber: v?.protocolNumber, reportNumber: v?.reportNumber };
};

export { categoryApprover };

export function newProtocol(
  trainsetId: string,
  template: Template,
  vehicleId: string | undefined,
  order: number,
  user?: string,
  options: NewProtocolOptions = {},
): ProtocolInstance {
  const stamp = now();
  const category = options.category || { name: 'Vstupný' };
  // Kategória so schvaľovaním majstrom (vstupné kontroly) ide bez TK, preto ani bez výberovej kontroly TK.
  const approver = categoryApprover(category);
  return {
    id: uid(),
    trainsetId,
    templateId: template.id,
    templateSnapshot: template,
    subjectType: template.header.subjectType,
    vehicleId,
    order,
    status: 'not_started',
    protocolNumber: options.numbers?.protocolNumber?.trim() || '',
    reportNumber: options.numbers?.reportNumber?.trim() || '',
    protocolType: category.name,
    nokNotAllowed: category.nokNotAllowed || undefined,
    approver: approver === 'foreman' ? 'foreman' : undefined,
    repeatOf: options.repeatOf,
    measuringDevices: [],
    answers: {},
    history: [{ id: uid(), action: options.repeatOf ? 'repeated' : 'created', createdAt: stamp, user }],
    // Náhodný výber na výberovú kontrolu TK sa urobí pri vytvorení, aby majster vedel privolať kontrolóra.
    spotCheckRequired: approver === 'foreman' ? undefined : rollSpotCheck(template) || undefined,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

/** Kto podpisuje: meno a osobné číslo prihláseného používateľa. */
export type Signer = { name: string; personalNumber?: string };
const signature = (u: Signer, at: string): Signature => stripUndefined({ name: u.name, personalNumber: u.personalNumber || undefined, at });

/** Zostaví argumenty pre update(): striedavo FieldPath a hodnota. undefined = zmazanie poľa. */
function fieldArgs(entries: [FieldPath | string, unknown][]): [FieldPath | string, unknown, ...unknown[]] {
  const flat: unknown[] = [];
  for (const [path, value] of entries) flat.push(path, value === undefined ? deleteField() : value);
  return flat as [FieldPath | string, unknown, ...unknown[]];
}

export const protocolRepo = {
  async list(sid: string): Promise<ProtocolInstance[]> {
    const d = await ready();
    const snap = await getDocs(collection(d, 'trainsets', sid, 'protocols'));
    return snap.docs.map((x) => normalizeProtocol({ ...(x.data() as RawProtocol), id: x.id }, sid)).sort((a, b) => a.order - b.order);
  },
  async get(sid: string, pid: string): Promise<ProtocolInstance | undefined> {
    const d = await ready();
    const snap = await getDoc(protocolRef(d, sid, pid));
    return snap.exists() ? normalizeProtocol({ ...(snap.data() as RawProtocol), id: pid }, sid) : undefined;
  },
  /** Priebežné sledovanie protokolu – zmeny od kolegov aj dokončené nahrávanie fotografií sa zobrazia hneď. */
  subscribe(sid: string, pid: string, next: (p: ProtocolInstance | null) => void, fail: (e: Error) => void): () => void {
    let unsubscribe: () => void = () => undefined;
    let cancelled = false;
    ready().then(
      (d) => {
        if (cancelled) return;
        unsubscribe = onSnapshot(
          protocolRef(d, sid, pid),
          (snap) => next(snap.exists() ? normalizeProtocol({ ...(snap.data() as RawProtocol), id: pid }, sid) : null),
          fail,
        );
      },
      (e: Error) => fail(e),
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  },
  async add(sid: string, protocols: ProtocolInstance[]) {
    if (!protocols.length) return;
    const d = await ready();
    const batch = writeBatch(d);
    const index: [FieldPath | string, unknown][] = [];
    for (const p of protocols) {
      batch.set(protocolRef(d, sid, p.id), stripUndefined(p));
      index.push([new FieldPath('protocolIndex', p.id), stripUndefined(summarize(p))]);
    }
    index.push(['updatedAt', now()]);
    batch.update(trainsetRef(d, sid), ...fieldArgs(index));
    await write(batch.commit());
  },
  /** Uloží iba zmenené časti jednej odpovede. Fotografie sa menia výhradne cez frontu a removePhoto. */
  async saveAnswer(p: ProtocolInstance, fieldId: string, patch: Partial<Omit<Answer, 'photos' | 'fieldId'>>, user?: PersonRef) {
    const d = await ready();
    const stamp = now();
    // Kto bod vyplnil: meno, osobné číslo a ID prihláseného (viac profesií v jednom protokole).
    const who = { updatedBy: user?.name, updatedByPn: user?.personalNumber || undefined, updatedById: user?.id };
    const merged: Answer = { ...p.answers[fieldId], ...patch, fieldId, updatedAt: stamp, ...who };
    const next: ProtocolInstance = {
      ...p,
      answers: { ...p.answers, [fieldId]: merged },
      status: p.status === 'not_started' ? 'in_progress' : p.status,
      updatedAt: stamp,
    };
    const entries: [FieldPath | string, unknown][] = Object.entries({ ...patch, fieldId, updatedAt: stamp, ...who }).map(
      ([k, v]) => [new FieldPath('answers', fieldId, k), v === undefined ? undefined : stripUndefined(v)],
    );
    entries.push(['status', next.status], ['updatedAt', stamp]);
    // Zmena odpovede ruší skoršie potvrdenie kontrolného bodu TK.
    if (p.inspections?.[fieldId]) entries.push([new FieldPath('inspections', fieldId), undefined]);
    const batch = writeBatch(d);
    batch.update(protocolRef(d, p.trainsetId, p.id), ...fieldArgs(entries));
    batch.update(trainsetRef(d, p.trainsetId), new FieldPath('protocolIndex', p.id), stripUndefined(summarize(next)), 'updatedAt', stamp);
    await write(batch.commit());
  },
  async updateHeader(
    p: ProtocolInstance,
    patch: Partial<Pick<ProtocolInstance, 'protocolNumber' | 'reportNumber' | 'protocolType' | 'measuringDevices'>>,
  ) {
    const d = await ready();
    const stamp = now();
    const next = { ...p, ...patch, updatedAt: stamp };
    const batch = writeBatch(d);
    batch.update(protocolRef(d, p.trainsetId, p.id), stripUndefined({ ...patch, updatedAt: stamp }));
    batch.update(trainsetRef(d, p.trainsetId), new FieldPath('protocolIndex', p.id), stripUndefined(summarize(next)), 'updatedAt', stamp);
    await write(batch.commit());
  },
  async close(p: ProtocolInstance, user: Signer) {
    const stamp = now();
    await this.transition(
      p,
      { status: 'closed', closedAt: stamp, closedBy: user.name, performers: performersOf(p, user, stamp), signatures: { performed: signature(user, stamp) } },
      'closed',
      user.name,
    );
  },
  async reopen(p: ProtocolInstance, user: string, reason: string) {
    const d = await ready();
    const stamp = now();
    const entry: ProtocolHistoryEntry = { id: uid(), action: 'reopened', note: reason, createdAt: stamp, user };
    const next: ProtocolInstance = {
      ...p,
      status: 'in_progress',
      closedAt: undefined,
      closedBy: undefined,
      approvedAt: undefined,
      approvedBy: undefined,
      returnNote: undefined,
      updatedAt: stamp,
    };
    const batch = writeBatch(d);
    batch.update(protocolRef(d, p.trainsetId, p.id), {
      status: 'in_progress',
      closedAt: deleteField(),
      closedBy: deleteField(),
      approvedAt: deleteField(),
      approvedBy: deleteField(),
      'signatures.approved': deleteField(),
      returnNote: deleteField(),
      updatedAt: stamp,
      history: arrayUnion(entry),
    });
    batch.update(trainsetRef(d, p.trainsetId), new FieldPath('protocolIndex', p.id), stripUndefined(summarize(next)), 'updatedAt', stamp);
    await write(batch.commit());
  },
  /** Pracovník odovzdá vyplnený protokol kontrolórovi TK. */
  async submit(p: ProtocolInstance, user: Signer) {
    const stamp = now();
    await this.transition(
      p,
      {
        status: 'review',
        submittedAt: stamp,
        submittedBy: user.name,
        returnNote: undefined,
        performers: performersOf(p, user, stamp),
        signatures: { performed: signature(user, stamp) },
      },
      'submitted',
      user.name,
    );
  },
  /** Kontrolór schváli protokol – tým sa uzatvorí („Doklad kontroloval“). */
  async approve(p: ProtocolInstance, user: Signer) {
    const stamp = now();
    await this.transition(
      p,
      { status: 'closed', approvedAt: stamp, approvedBy: user.name, closedAt: stamp, closedBy: user.name, signatures: { approved: signature(user, stamp) } },
      'approved',
      user.name,
    );
  },
  /** Výberová kontrola počas práce („Skúšku kontroloval“) – kontrolór TK. */
  async spotCheck(p: ProtocolInstance, user: Signer, note?: string) {
    const stamp = now();
    await this.transition(p, { signatures: { spotCheck: signature(user, stamp) } }, 'spot_checked', user.name, note);
  },
  /** Kontrolór vráti protokol na doplnenie s poznámkou. */
  async returnToWorker(p: ProtocolInstance, user: string, note: string) {
    await this.transition(p, { status: 'in_progress', returnNote: note }, 'returned', user, note);
  },
  /** Potvrdenie alebo zrušenie potvrdenia kontrolného bodu TK. */
  async confirmInspection(p: ProtocolInstance, fieldId: string, user: string, confirmed: boolean) {
    const d = await ready();
    const stamp = now();
    await write(
      updateDoc(
        protocolRef(d, p.trainsetId, p.id),
        new FieldPath('inspections', fieldId),
        confirmed ? { by: user, at: stamp } : deleteField(),
        'updatedAt',
        stamp,
      ),
    );
  },
  /** Majster pridelí protokol pracovníkom s číslom protokolu a hlásenia (bez nich sa prideliť nedá). */
  /**
   * Pridelenie pracovníkov za pracovné skupiny: nahradí sa pridelenie len pre skupiny `groups`
   * (majster prideľuje za svoju skupinu, pridelenie iných skupín ostáva).
   */
  async assign(p: ProtocolInstance, assignees: PersonRef[], groups: string[], user: string) {
    if (p.status === 'closed' || p.status === 'review') throw new Error('Odovzdaný alebo uzatvorený protokol už nemožno prideliť.');
    const stamp = now();
    const people = assignees.map((a) => stripUndefined({ id: a.id, name: a.name, personalNumber: a.personalNumber || undefined, groupId: a.groupId }));
    const kept = (p.assignees || []).filter((a) => a.groupId && !groups.includes(a.groupId));
    await this.transition(
      p,
      { assignees: [...kept, ...people], assignedAt: stamp, assignedBy: user },
      'assigned',
      user,
      people.length ? people.map((x) => x.name).join(', ') : 'pridelenie zrušené',
    );
  },
  /** Číslo protokolu a hlásenia (PM, admin) – pri zmene na vozidle sa prenesú do jeho neuzatvorených protokolov. */
  async setNumbers(trainsetId: string, ids: string[], numbers: { protocolNumber?: string; reportNumber?: string }) {
    const d = await ready();
    const fresh = await trainsetRepo.get(trainsetId);
    if (!fresh) return;
    const stamp = now();
    const batch = writeBatch(d);
    const data: Record<string, string> = {};
    if (numbers.protocolNumber !== undefined) data.protocolNumber = numbers.protocolNumber.trim();
    if (numbers.reportNumber !== undefined) data.reportNumber = numbers.reportNumber.trim();
    const index: unknown[] = [];
    for (const id of ids) {
      const s = fresh.protocolIndex[id];
      if (!s || s.status === 'closed') continue;
      batch.update(protocolRef(d, trainsetId, id), { ...data, updatedAt: stamp });
      index.push(new FieldPath('protocolIndex', id, 'protocolNumber'), data.protocolNumber ?? s.protocolNumber);
      if (data.reportNumber !== undefined) index.push(new FieldPath('protocolIndex', id, 'reportNumber'), data.reportNumber);
    }
    if (!index.length) return;
    batch.update(trainsetRef(d, trainsetId), ...(index as [FieldPath, unknown]), 'updatedAt', stamp);
    await write(batch.commit());
  },
  /** Opakovaná skúška: nový protokol prepojený s pôvodným (pôvodný ostáva v evidencii). */
  async repeat(p: ProtocolInstance, template: Template, order: number, user: string): Promise<ProtocolInstance> {
    if (p.repeatedBy) throw new Error('Tento protokol už bol zopakovaný.');
    const d = await ready();
    const stamp = now();
    const next = newProtocol(p.trainsetId, template, p.vehicleId, order, user, {
      category: { name: p.protocolType, nokNotAllowed: p.nokNotAllowed, approver: p.approver || 'tk' },
      numbers: { protocolNumber: p.protocolNumber, reportNumber: p.reportNumber },
      repeatOf: p.id,
    });
    const entry: ProtocolHistoryEntry = { id: uid(), action: 'repeated', note: 'Skúška sa opakuje v novom protokole', createdAt: stamp, user };
    const original: ProtocolInstance = { ...p, repeatedBy: next.id, updatedAt: stamp };
    const batch = writeBatch(d);
    batch.set(protocolRef(d, p.trainsetId, next.id), stripUndefined(next));
    batch.update(protocolRef(d, p.trainsetId, p.id), { repeatedBy: next.id, updatedAt: stamp, history: arrayUnion(entry) });
    batch.update(
      trainsetRef(d, p.trainsetId),
      new FieldPath('protocolIndex', next.id),
      stripUndefined(summarize(next)),
      new FieldPath('protocolIndex', p.id),
      stripUndefined(summarize(original)),
      'updatedAt',
      stamp,
    );
    await write(batch.commit());
    return next;
  },
  async transition(
    p: ProtocolInstance,
    patch: Partial<ProtocolInstance>,
    action: ProtocolHistoryEntry['action'],
    user: string,
    note?: string,
  ) {
    const d = await ready();
    const stamp = now();
    const entry = stripUndefined<ProtocolHistoryEntry>({ id: uid(), action, note, createdAt: stamp, user });
    // Podpisy sa zlučujú s existujúcimi (výberová kontrola sa pri odovzdaní neprepíše).
    const { signatures, ...rest } = patch;
    const next: ProtocolInstance = { ...p, ...rest, signatures: { ...p.signatures, ...signatures }, updatedAt: stamp };
    const entries: [FieldPath | string, unknown][] = Object.entries(rest).map(([k, v]) => [k, v]);
    for (const [k, v] of Object.entries(signatures || {})) entries.push([new FieldPath('signatures', k), v]);
    entries.push(['updatedAt', stamp], ['history', arrayUnion(entry)]);
    const batch = writeBatch(d);
    batch.update(protocolRef(d, p.trainsetId, p.id), ...fieldArgs(entries));
    batch.update(trainsetRef(d, p.trainsetId), new FieldPath('protocolIndex', p.id), stripUndefined(summarize(next)), 'updatedAt', stamp);
    await write(batch.commit());
  },
  /**
   * Prechod nezačatých protokolov na novú verziu šablóny (ponúka TPV pri uložení novej verzie).
   * Preskočí protokol, ktorý medzitým niekto začal vypĺňať; pridelenie, čísla a výberová kontrola ostanú.
   */
  async upgradeTemplate(items: { trainsetId: string; protocolId: string }[], t: Template, user: string): Promise<number> {
    let moved = 0;
    for (const it of items) {
      const p = await this.get(it.trainsetId, it.protocolId);
      if (!p || p.status !== 'not_started' || Object.keys(p.answers).length) continue;
      if (p.templateSnapshot?.version === t.version && p.templateSnapshot?.updatedAt === t.updatedAt) continue;
      await this.transition(p, { templateSnapshot: t }, 'upgraded', user, `verzia ${p.templateSnapshot?.version || '?'} → ${t.version}`);
      moved++;
    }
    return moved;
  },
  async addPhotos(p: ProtocolInstance, fieldId: string, blobs: Blob[]) {
    await queuePhotos(protocolDocPath(p.trainsetId, p.id), ['answers', fieldId, 'photos'], `trainsets/${p.trainsetId}`, blobs, `${p.id}_`);
  },
  async removePhoto(p: ProtocolInstance, fieldId: string, url: string) {
    const d = await ready();
    await write(updateDoc(protocolRef(d, p.trainsetId, p.id), new FieldPath('answers', fieldId, 'photos'), arrayRemove(url), 'updatedAt', now()));
    await deleteStorageUrl(url);
  },
  async remove(p: ProtocolInstance) {
    const d = await ready();
    await removeQueuedFor(protocolDocPath(p.trainsetId, p.id));
    const urls = Object.values(p.answers).flatMap((a) => a.photos || []);
    await Promise.all(urls.map(deleteStorageUrl));
    await deleteStorageFolder(`trainsets/${p.trainsetId}`, (name) => name.startsWith(`${p.id}_`));
    const batch = writeBatch(d);
    batch.delete(protocolRef(d, p.trainsetId, p.id));
    batch.update(trainsetRef(d, p.trainsetId), new FieldPath('protocolIndex', p.id), deleteField(), 'updatedAt', now());
    await write(batch.commit());
  },
};

// ---------------------------------------------------------------- súpravy

type RawTrainset = Partial<Trainset> & { id: string; protocols?: RawProtocol[] };

function normalizeTrainset(raw: RawTrainset): Trainset {
  return {
    id: raw.id,
    name: raw.name || '',
    customer: raw.customer || '',
    orderNumber: raw.orderNumber || '',
    orderTypes: raw.orderTypes || [],
    orderScopes: raw.orderScopes || [],
    ecmF2: raw.ecmF2 || '',
    series: raw.series || '',
    status: raw.status || 'active',
    vehicles: raw.vehicles || [],
    protocolIndex: raw.protocolIndex || {},
    createdAt: raw.createdAt || '',
    updatedAt: raw.updatedAt || '',
  };
}

/**
 * Prevod zo staršieho formátu, kde boli všetky protokoly v jednom dokumente súpravy.
 * Protokoly sa presunú do podkolekcie a dostanú kópiu aktuálnej šablóny.
 */
async function migrateLegacy(d: Firestore, raw: RawTrainset, templates: () => Promise<Template[]>): Promise<Trainset> {
  const all = await templates();
  const set = normalizeTrainset(raw);
  const batch = writeBatch(d);
  const index: Trainset['protocolIndex'] = { ...set.protocolIndex };
  (raw.protocols || []).forEach((legacy, i) => {
    const template = all.find((t) => t.id === legacy.templateId) || null;
    const p = normalizeProtocol(
      {
        ...legacy,
        templateSnapshot: template,
        order: i + 1,
        history: [{ id: uid(), action: 'created', note: 'Prenesené zo staršej verzie aplikácie', createdAt: legacy.createdAt || now() }],
      },
      raw.id,
    );
    index[p.id] = summarize(p);
    batch.set(protocolRef(d, raw.id, p.id), stripUndefined(p));
  });
  batch.update(trainsetRef(d, raw.id), { protocolIndex: stripUndefined(index), protocols: deleteField() });
  // Nečakáme – offline sa migrácia dokončí po pripojení, lokálne údaje sú hneď správne.
  void write(batch.commit()).catch((e) => console.warn('Prevod súpravy zlyhal', raw.id, e));
  return { ...set, protocolIndex: index };
}

function templateLoader() {
  let cache: Promise<Template[]> | undefined;
  return () => (cache ??= templateRepo.list());
}

const META_KEYS: (keyof TrainsetMeta)[] = ['name', 'customer', 'orderNumber', 'orderTypes', 'orderScopes', 'ecmF2', 'series', 'status', 'vehicles'];

export const trainsetRepo = {
  async list(): Promise<Trainset[]> {
    const d = await ready();
    const snap = await getDocs(collection(d, 'trainsets'));
    const templates = templateLoader();
    const items = await Promise.all(
      snap.docs.map((x) => {
        const raw = { ...(x.data() as RawTrainset), id: x.id };
        return Array.isArray(raw.protocols) ? migrateLegacy(d, raw, templates) : normalizeTrainset(raw);
      }),
    );
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async get(id: string): Promise<Trainset | undefined> {
    const d = await ready();
    const snap = await getDoc(trainsetRef(d, id));
    if (!snap.exists()) return undefined;
    const raw = { ...(snap.data() as RawTrainset), id };
    return Array.isArray(raw.protocols) ? migrateLegacy(d, raw, templateLoader()) : normalizeTrainset(raw);
  },
  async create(set: Trainset, protocols: ProtocolInstance[]) {
    const d = await ready();
    const batch = writeBatch(d);
    const index: Trainset['protocolIndex'] = {};
    for (const p of protocols) {
      batch.set(protocolRef(d, set.id, p.id), stripUndefined(p));
      index[p.id] = summarize(p);
    }
    batch.set(trainsetRef(d, set.id), stripUndefined({ ...set, protocolIndex: index }));
    await write(batch.commit());
  },
  /** Uloží len základné údaje zákazky – prehľad protokolov sa neprepisuje. */
  async updateMeta(id: string, meta: TrainsetMeta) {
    const d = await ready();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- typ UpdateData z Firestore neprijíma unknown
    const patch: Record<string, any> = { updatedAt: now() };
    for (const k of META_KEYS) patch[k] = meta[k];
    await write(updateDoc(trainsetRef(d, id), stripUndefined(patch)));
  },
  /** Odstráni súpravu vrátane protokolov, chýb a všetkých fotografií. */
  async remove(id: string) {
    const d = await ready();
    const protocols = await getDocs(collection(d, 'trainsets', id, 'protocols'));
    const travelers = await getDocs(collection(d, 'trainsets', id, 'travelers'));
    const findings = await getDocs(query(collection(d, 'findings'), where('trainsetId', '==', id)));
    await removeQueuedFor(`trainsets/${id}`);
    for (const f of findings.docs) await findingRepo.remove({ ...(f.data() as Finding), id: f.id });
    for (const p of protocols.docs) {
      const urls = Object.values(normalizeProtocol({ ...(p.data() as RawProtocol), id: p.id }, id).answers).flatMap((a) => a.photos || []);
      await Promise.all(urls.map(deleteStorageUrl));
    }
    await deleteStorageFolder(`trainsets/${id}`);
    await deleteDocs(d, [...protocols.docs.map((p) => protocolRef(d, id, p.id)), ...travelers.docs.map((x) => travelerRef(d, id, x.id)), trainsetRef(d, id)]);
  },
  async countFindings(id: string): Promise<number> {
    const d = await ready();
    return (await getDocs(query(collection(d, 'findings'), where('trainsetId', '==', id)))).docs.length;
  },
};

// ---------------------------------------------------------------- sprievodky opravy

const travelerTemplateRef = (d: Firestore, id: string) => doc(d, 'travelerTemplates', id);
const travelerRef = (d: Firestore, sid: string, id: string) => doc(d, 'trainsets', sid, 'travelers', id);

export const travelerTemplateRepo = {
  async list(): Promise<TravelerTemplate[]> {
    const d = await ready();
    const snap = await getDocs(collection(d, 'travelerTemplates'));
    return snap.docs.map((x) => ({ ...(x.data() as TravelerTemplate), id: x.id })).sort((a, b) => a.code.localeCompare(b.code, 'sk'));
  },
  async get(id: string): Promise<TravelerTemplate | undefined> {
    const d = await ready();
    const snap = await getDoc(travelerTemplateRef(d, id));
    return snap.exists() ? { ...(snap.data() as TravelerTemplate), id } : undefined;
  },
  async save(t: TravelerTemplate, user?: string): Promise<TravelerTemplate> {
    const d = await ready();
    const saved = stripUndefined({ ...t, updatedAt: now(), updatedBy: user || t.updatedBy });
    await write(setDoc(travelerTemplateRef(d, t.id), saved));
    return saved;
  },
  async remove(id: string) {
    const d = await ready();
    await deleteDocs(d, [travelerTemplateRef(d, id)]);
  },
};

export const travelerRepo = {
  async list(sid: string): Promise<TravelerInstance[]> {
    const d = await ready();
    const snap = await getDocs(collection(d, 'trainsets', sid, 'travelers'));
    return snap.docs.map((x) => ({ ...(x.data() as TravelerInstance), id: x.id }));
  },
  /** Už založené (začaté) sprievodky podľa šablóny vo všetkých súpravách, ktoré majú staršiu kópiu šablóny. */
  async outdated(t: TravelerTemplate): Promise<TravelerInstance[]> {
    const d = await ready();
    const sets = await trainsetRepo.list();
    const out: TravelerInstance[] = [];
    for (const s of sets) {
      const snap = await getDocs(query(collection(d, 'trainsets', s.id, 'travelers'), where('templateId', '==', t.id)));
      for (const x of snap.docs) {
        const inst = { ...(x.data() as TravelerInstance), id: x.id };
        if (inst.templateSnapshot?.updatedAt !== t.updatedAt) out.push(inst);
      }
    }
    return out;
  },
  /**
   * Prechod začatých sprievodiek na aktuálnu podobu šablóny: potvrdené riadky ostanú (kľúč = ID riadku),
   * nové riadky pribudnú, odstránené sa prestanú zobrazovať.
   */
  async upgrade(list: TravelerInstance[], t: TravelerTemplate, user: string): Promise<number> {
    const d = await ready();
    const stamp = now();
    for (let i = 0; i < list.length; i += 400) {
      const batch = writeBatch(d);
      for (const inst of list.slice(i, i + 400))
        batch.update(travelerRef(d, inst.trainsetId, inst.id), 'templateSnapshot', stripUndefined(t), 'updatedAt', stamp, 'updatedBy', user);
      await write(batch.commit());
    }
    return list.length;
  },
  /** Priebežné sledovanie sprievodky – podpisy kolegov sa zobrazia hneď. */
  subscribe(sid: string, id: string, next: (t: TravelerInstance | null) => void, fail: (e: Error) => void): () => void {
    let unsubscribe: () => void = () => undefined;
    let cancelled = false;
    ready().then(
      (d) => {
        if (cancelled) return;
        unsubscribe = onSnapshot(travelerRef(d, sid, id), (snap) => next(snap.exists() ? { ...(snap.data() as TravelerInstance), id } : null), fail);
      },
      (e: Error) => fail(e),
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  },
  /**
   * Zapíše stav jedného riadku. Prvý zápis založí sprievodku s kópiou šablóny (ďalšie zmeny šablóny ju neovplyvnia).
   * Riadok sa prepisuje celý cez cestu poľa, takže súčasné podpisy kolegov v iných riadkoch sa neprepíšu.
   */
  async setRow(
    sid: string,
    id: string,
    create: Omit<TravelerInstance, 'rows' | 'createdAt' | 'updatedAt'> | null,
    rowId: string,
    state: TravelerRowState | null,
    user: string,
  ) {
    const d = await ready();
    const stamp = now();
    const r = travelerRef(d, sid, id);
    const exists = (await getDoc(r)).exists();
    if (!exists) {
      if (!create) throw new Error('Sprievodka neexistuje.');
      await write(
        setDoc(r, stripUndefined({ ...create, rows: state ? { [rowId]: state } : {}, createdAt: stamp, updatedAt: stamp, updatedBy: user })),
      );
      return;
    }
    await write(updateDoc(r, new FieldPath('rows', rowId), state ? stripUndefined(state) : deleteField(), 'updatedAt', stamp, 'updatedBy', user));
  },
};

// ---------------------------------------------------------------- evidencia chýb

const findingRef = (d: Firestore, id: string) => doc(d, 'findings', id);

function normalizeFinding(raw: Partial<Finding> & { id: string }): Finding {
  return {
    labelNumber: '',
    repairDescription: '',
    beforePhotos: [],
    afterPhotos: [],
    history: [],
    location: '',
    category: '',
    description: '',
    priority: 'medium',
    number: '',
    trainsetId: '',
    createdAt: '',
    updatedAt: '',
    ...raw,
    // Stav „Overené“ bol zlúčený s „Uzatvorené“.
    status: (raw.status as string) === 'verified' ? 'closed' : raw.status || 'new',
  } as Finding;
}

/** Pridelí ďalšie číslo TK-RR-NNNN atomicky (transakcia nad počítadlom). Vyžaduje pripojenie. */
async function nextFindingNumber(d: Firestore): Promise<string> {
  const year = String(new Date().getFullYear()).slice(-2);
  const prefix = `TK-${year}-`;
  const counter = doc(d, 'counters', `findings-${year}`);
  let seed = 0;
  if (!(await getDoc(counter)).exists()) {
    // Prvé použitie počítadla – nadviažeme na už existujúce čísla.
    const existing = await getDocs(collection(d, 'findings'));
    seed = Math.max(
      0,
      ...existing.docs
        .map((x) => String(x.data().number || ''))
        .filter((n) => n.startsWith(prefix))
        .map((n) => Number(n.slice(prefix.length)))
        .filter(Number.isFinite),
    );
  }
  try {
    const value = await runTransaction(d, async (tx) => {
      const snap = await tx.get(counter);
      const current = snap.exists() ? Number(snap.data()?.value) || 0 : 0;
      const next = Math.max(current, seed) + 1;
      tx.set(counter, { value: next, updatedAt: now() });
      return next;
    });
    return `${prefix}${String(value).padStart(4, '0')}`;
  } catch (error) {
    if (!navigator.onLine || ['unavailable', 'failed-precondition'].includes(errorCode(error)))
      throw new Error('Na pridelenie čísla chyby je potrebné pripojenie na internet. Skúste to znova po pripojení.');
    throw error;
  }
}

function historyEntry(action: FindingHistoryEntry['action'], note: string, user: AppUser, stamp: string): FindingHistoryEntry {
  return stripUndefined({ id: uid(), action, note, createdAt: stamp, user: user.name, userId: user.id });
}

export type NewFindingInput = Pick<
  Finding,
  'labelNumber' | 'trainsetId' | 'vehicleId' | 'groupId' | 'location' | 'category' | 'description' | 'priority'
>;

export const findingRepo = {
  async list(): Promise<Finding[]> {
    const d = await ready();
    const snap = await getDocs(collection(d, 'findings'));
    return snap.docs.map((x) => normalizeFinding({ ...(x.data() as Finding), id: x.id })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async get(id: string): Promise<Finding | undefined> {
    const d = await ready();
    const snap = await getDoc(findingRef(d, id));
    return snap.exists() ? normalizeFinding({ ...(snap.data() as Finding), id }) : undefined;
  },
  subscribe(id: string, next: (f: Finding | null) => void, fail: (e: Error) => void): () => void {
    let unsubscribe: () => void = () => undefined;
    let cancelled = false;
    ready().then(
      (d) => {
        if (cancelled) return;
        unsubscribe = onSnapshot(
          findingRef(d, id),
          (snap) => next(snap.exists() ? normalizeFinding({ ...(snap.data() as Finding), id }) : null),
          fail,
        );
      },
      (e: Error) => fail(e),
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  },
  async create(input: NewFindingInput, photos: Blob[], user: AppUser): Promise<string> {
    const d = await ready();
    const number = await nextFindingNumber(d);
    const stamp = now();
    const finding: Finding = {
      ...input,
      id: uid(),
      number,
      status: 'new',
      beforePhotos: [],
      afterPhotos: [],
      repairDescription: '',
      createdAt: stamp,
      updatedAt: stamp,
      createdBy: user.name,
      createdById: user.id,
      history: [{ id: uid(), action: 'created', note: 'Chyba zaevidovaná', createdAt: stamp, user: user.name, userId: user.id }],
    };
    await write(setDoc(findingRef(d, finding.id), stripUndefined(finding)));
    if (photos.length) await queuePhotos(`findings/${finding.id}`, ['beforePhotos'], `findings/${finding.id}`, photos);
    return finding.id;
  },
  async changeStatus(item: Finding, status: FindingStatus, note: string, user: AppUser) {
    const d = await ready();
    const stamp = now();
    const entry = historyEntry(status, note, user, stamp);
    await write(updateDoc(findingRef(d, item.id), { status, updatedAt: stamp, history: arrayUnion(entry) }));
  },
  /** Pridelí (alebo prepridelí) opravu konkrétnemu pracovníkovi. */
  async assign(item: Finding, assignee: AppUser, note: string, user: AppUser) {
    const d = await ready();
    const stamp = now();
    const again = item.status !== 'new';
    const text = `${again ? 'Nové pridelenie' : 'Pridelené'}: ${assignee.name}${note ? ` – ${note}` : ''}`;
    const entry = historyEntry(again ? 'reassigned' : 'assigned', text, user, stamp);
    await write(
      updateDoc(findingRef(d, item.id), {
        status: item.status === 'new' ? 'assigned' : item.status,
        assignedTo: assignee.id,
        assignedToName: assignee.name,
        updatedAt: stamp,
        history: arrayUnion(entry),
      }),
    );
  },
  /** Úprava základných údajov chyby. Do histórie sa zapíše, čo sa zmenilo. */
  async updateDetails(item: Finding, patch: Partial<NewFindingInput>, changes: string[], user: AppUser) {
    if (!changes.length) return;
    const d = await ready();
    const stamp = now();
    const entry = historyEntry('edited', `Upravené: ${changes.join(', ')}`, user, stamp);
    const data: Record<string, unknown> = { updatedAt: stamp, history: arrayUnion(entry) };
    for (const [k, v] of Object.entries(patch))
      data[k] = v === undefined || v === '' ? (k === 'vehicleId' || k === 'groupId' ? deleteField() : '') : v;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- typ UpdateData z Firestore neprijíma unknown
    await write(updateDoc(findingRef(d, item.id), data as Record<string, any>));
  },
  async saveAssessment(item: Finding, technicalAssessment: string, proposedSolution: string, user: AppUser) {
    const d = await ready();
    const stamp = now();
    const entry = historyEntry('assessed', 'Technické posúdenie uložené', user, stamp);
    await write(
      updateDoc(findingRef(d, item.id), {
        technicalAssessment,
        proposedSolution,
        assessedBy: user.name,
        assessedAt: stamp,
        updatedAt: stamp,
        history: arrayUnion(entry),
      }),
    );
  },
  async saveRepairDescription(item: Finding, repairDescription: string) {
    const d = await ready();
    await write(updateDoc(findingRef(d, item.id), { repairDescription, updatedAt: now() }));
  },
  async addPhotos(item: Finding, field: FindingPhotoField, blobs: Blob[]) {
    await queuePhotos(`findings/${item.id}`, [field], `findings/${item.id}`, blobs);
  },
  async removePhoto(item: Finding, field: FindingPhotoField, url: string) {
    const d = await ready();
    await write(updateDoc(findingRef(d, item.id), field, arrayRemove(url), 'updatedAt', now()));
    await deleteStorageUrl(url);
  },
  async remove(item: Pick<Finding, 'id'> & Partial<Finding>) {
    const d = await ready();
    await removeQueuedFor(`findings/${item.id}`);
    await Promise.all([...(item.beforePhotos || []), ...(item.afterPhotos || [])].map(deleteStorageUrl));
    await deleteStorageFolder(`findings/${item.id}`);
    await write(writeBatch(d).delete(findingRef(d, item.id)).commit());
  },
};

// ---------------------------------------------------------------- používatelia

export const userRepo = {
  async list(): Promise<AppUser[]> {
    const d = await ready();
    const snap = await getDocs(collection(d, 'users'));
    return snap.docs.map((x) => ({ ...(x.data() as AppUser), id: x.id })).sort((a, b) => a.name.localeCompare(b.name, 'sk'));
  },
  async get(id: string): Promise<AppUser | undefined> {
    const d = await ready();
    const snap = await getDoc(doc(d, 'users', id));
    return snap.exists() ? { ...(snap.data() as AppUser), id } : undefined;
  },
  async save(user: AppUser) {
    const d = await ready();
    await write(setDoc(doc(d, 'users', user.id), stripUndefined({ ...user, updatedAt: now() })));
  },
  /**
   * Odstráni používateľa. Jeho meno zostáva v histórii protokolov a chýb (ukladá sa ako text),
   * otvorené chyby pridelené tomuto používateľovi môže majster prideliť inému.
   */
  async remove(id: string) {
    const d = await ready();
    await write(writeBatch(d).delete(doc(d, 'users', id)).commit());
  },
  /** Zmena vlastného PIN-u. pinHash null = PIN zrušiť. Mení len PIN, ostatné údaje (rola, skupiny) nie. */
  async setOwnPin(id: string, pinHash: string | null) {
    const d = await ready();
    await write(updateDoc(doc(d, 'users', id), { pinHash: pinHash ?? deleteField(), pinPrompted: true, updatedAt: now() }));
  },
  async markPinPrompted(id: string) {
    const d = await ready();
    await write(updateDoc(doc(d, 'users', id), { pinPrompted: true, updatedAt: now() }));
  },
};

// ---------------------------------------------------------------- pracovné skupiny

/** Predvolené kategórie (druhy) protokolov. */
export const DEFAULT_CATEGORIES: ProtocolCategory[] = [
  { name: 'Vstupný' },
  { name: 'Výstupný', nokNotAllowed: true },
  { name: 'Oprava' },
];

/** Kategórie protokolov – jeden dokument system/categories (spravuje TPV/admin). */
export const categoryRepo = {
  async list(): Promise<ProtocolCategory[]> {
    const d = await ready();
    const snap = await getDoc(doc(d, 'system', 'categories'));
    const items = snap.exists() ? (snap.data().items as ProtocolCategory[] | undefined) : undefined;
    return items?.length ? items : DEFAULT_CATEGORIES;
  },
  async save(items: ProtocolCategory[]) {
    const d = await ready();
    const clean = items
      .map((c) => stripUndefined({ name: c.name.trim(), nokNotAllowed: c.nokNotAllowed || undefined, approver: c.name.trim() ? categoryApprover(c) : undefined }))
      .filter((c) => c.name);
    if (new Set(clean.map((c) => c.name.toLowerCase())).size !== clean.length) throw new Error('Názvy kategórií sa nesmú opakovať.');
    await write(setDoc(doc(d, 'system', 'categories'), { items: clean, updatedAt: now() }));
  },
};

/** Číselník typov vozidiel a jednotiek (system/vehicleCatalog); spravuje PM a admin. */
export const catalogRepo = {
  async get(): Promise<VehicleCatalog> {
    const d = await ready();
    const snap = await getDoc(doc(d, 'system', 'vehicleCatalog'));
    const data = snap.exists() ? (snap.data() as Partial<VehicleCatalog>) : undefined;
    return data?.vehicleTypes?.length ? { vehicleTypes: data.vehicleTypes, unitTypes: data.unitTypes || [] } : DEFAULT_CATALOG;
  },
  async save(c: VehicleCatalog, user?: string) {
    const d = await ready();
    const clean: VehicleCatalog = {
      vehicleTypes: c.vehicleTypes.map((v) =>
        stripUndefined({ code: v.code.trim(), name: v.name.trim(), codePrefix: v.codePrefix?.trim() || undefined }),
      ),
      unitTypes: c.unitTypes.map((u) => stripUndefined({ series: u.series.trim(), name: u.name?.trim() || undefined, vehicles: u.vehicles })),
    };
    const problems = validateCatalog(clean);
    if (problems.length) throw new Error(problems.join('\n'));
    await write(setDoc(doc(d, 'system', 'vehicleCatalog'), stripUndefined({ ...clean, updatedAt: now(), updatedBy: user })));
    setCatalog(clean);
    return clean;
  },
};

export const groupRepo = {
  async list(): Promise<WorkGroup[]> {
    const d = await ready();
    const snap = await getDocs(collection(d, 'workGroups'));
    return snap.docs.map((x) => ({ ...(x.data() as WorkGroup), id: x.id })).sort((a, b) => a.name.localeCompare(b.name, 'sk'));
  },
  async save(group: WorkGroup) {
    const d = await ready();
    await write(setDoc(doc(d, 'workGroups', group.id), stripUndefined({ ...group, updatedAt: now() })));
  },
};
