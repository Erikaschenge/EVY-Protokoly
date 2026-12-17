export type TemplateStatus = 'draft' | 'active' | 'archived';
export type ProtocolStatus = 'not_started' | 'in_progress' | 'review' | 'closed';
export type SubjectType = 'single_vehicle' | 'vehicle_unit';
export type MeasuringMode = 'hidden' | 'optional' | 'required';
export type FieldType =
  | 'ok_nok'
  | 'number'
  | 'text'
  | 'multiline'
  | 'single_choice'
  | 'date'
  | 'time'
  | 'datetime'
  | 'binary'
  | 'ndt'
  /** Informačný blok – pokyny a upozornenia bez vstupu */
  | 'info'
  /** Riadok tabuľky – stĺpce definuje Template.tables */
  | 'table_row';
export type PhotoMode = 'optional' | 'always' | 'on_fail';
export type FieldScope = 'inspection' | 'all_vehicles' | 'selected_vehicles';
export type RuleKind = 'none' | 'range' | 'min' | 'max' | 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'tolerance' | 'manual';
export type EvalRule = { kind: RuleKind; min?: number; max?: number; target?: number; minus?: number; plus?: number };
export type ResultValue = 'OK' | 'NOK' | 'NA';

export type ReferenceImage = { id: string; name: string; dataUrl: string; caption?: string };
export type VehicleSlot = {
  id: string;
  roleCode: string;
  label: string;
  vehicleType?: string;
  series?: string;
  serialRequired: boolean;
  uicRequired: boolean;
};
export type HeaderDefinition = {
  subjectType: SubjectType;
  measuringMode: MeasuringMode;
  vehicleSlots: VehicleSlot[];
  templateEffectiveDate: string;
  subtitle?: string;
  /** Schválenie kontrolórom TK: bez schválenia, celý protokol, alebo len vybrané kontrolné body */
  approval?: ApprovalMode;
  /** Výberová kontrola počas práce: percento protokolov (napr. 5), pri ktorých treba privolať majstra/kontrolóra */
  spotCheckPercent?: number;
};
export type TableColumnKind = 'fixed' | 'image' | 'number' | 'ok_nok' | 'binary' | 'text' | 'date';
export type TableColumn = {
  id: string;
  label: string;
  kind: TableColumnKind;
  unit?: string;
  rule?: EvalRule;
  zeroMeaning?: string;
  oneMeaning?: string;
  expectedBinary?: 0 | 1;
};
export type TableDef = { id: string; title: string; columns: TableColumn[] };
export type ApprovalMode = 'none' | 'protocol' | 'points';
export type FieldDef = {
  id: string;
  rowType?: 'check' | 'measure' | 'component' | 'two_phase' | 'info' | 'final';
  displayNumber?: string;
  componentId?: string;
  componentCode?: string;
  materialNumber?: string;
  technicalLocation?: string;
  testPoint?: string;
  expectedText?: string;
  manualResult?: boolean;
  expectedBinary?: 0 | 1;
  zeroMeaning?: string;
  oneMeaning?: string;
  section: string;
  label: string;
  help?: string;
  type: FieldType;
  required?: boolean;
  allowNA?: boolean;
  unit?: string;
  options?: string[];
  rule?: EvalRule;
  photoMode?: PhotoMode;
  minPhotos?: number;
  referenceImages?: ReferenceImage[];
  /** Počet opakovaní bodu. Pri NDT počet kontrolovaných kusov v jednom bode. */
  quantity?: number;
  defaultMethod?: string;
  scope?: FieldScope;
  vehicleSlotIds?: string[];
  /** Kontrolný bod TK – vykonanie musí potvrdiť kontrolór (pri schválení „len vybrané body“) */
  inspectionPoint?: boolean;
  /** Riadok tabuľky: ID tabuľky v Template.tables */
  tableId?: string;
  /** Riadok tabuľky: hodnoty pevných stĺpcov podľa ID stĺpca */
  cells?: Record<string, string>;
  /** Pracovná skupina bodu (vypĺňa ho len pracovník tejto skupiny); prázdne = hlavná skupina šablóny */
  groupId?: string;
  /** Zastarané (v0.10): kód profesie – nahradila ho pracovná skupina bodu, ignoruje sa */
  profession?: string;
  /** Pri „Jednej možnosti“: možnosti, ktoré znamenajú NOK (napr. „Nevyhovel“) */
  nokOptions?: string[];
  /** Doplnené pri rozbalení bodov (fieldsFor) – definícia tabuľky riadku; neukladá sa */
  table?: TableDef;
};
export type Template = {
  id: string;
  code: string;
  name: string;
  vehicleSeries: string;
  version: string;
  /** Čo sa zmenilo v tejto verzii (povinné pri novej verzii aktívneho protokolu) */
  changeNote?: string;
  status: TemplateStatus;
  description: string;
  header: HeaderDefinition;
  fields: FieldDef[];
  sectionImages?: Record<string, ReferenceImage[]>;
  /** Tabuľky šablóny (stĺpce pre body typu „Riadok tabuľky“) */
  tables?: TableDef[];
  /** Poradie kapitol (aj prázdnych) – body sú uložené v poradí kapitol */
  sections?: string[];
  /** Pracovná skupina, ktorej protokol patrí */
  groupId?: string;
  /** Ďalšie pracovné skupiny (profesie), ktoré protokol vypĺňajú – ich majstri ho tiež vidia */
  extraGroupIds?: string[];
  /** Kategórie (druh protokolu), v ktorých sa šablóna dá použiť, napr. Vstupný, Výstupný; prázdne = všetky */
  categories?: string[];
  updatedAt: string;
  updatedBy?: string;
};
/** Kategória protokolu (druh): Vstupný, Výstupný, Oprava… */
export type ProtocolCategory = {
  name: string;
  /** Kto protokoly tejto kategórie schvaľuje: kontrolór TK (podľa šablóny) alebo majster (bez TK a výberovej kontroly) */
  approver?: 'tk' | 'foreman';
  /** NOK v takomto protokole bráni odovzdaniu súpravy – skúška sa musí zopakovať bez NOK */
  nokNotAllowed?: boolean;
};
/** Pracovník, ktorému je protokol pridelený / ktorý vypĺňal body */
export type PersonRef = { id: string; name: string; personalNumber?: string; /** za ktorú pracovnú skupinu je pridelený */ groupId?: string };

export type VehicleIdentity = {
  id: string;
  roleCode: string;
  label: string;
  vehicleType: string;
  series: string;
  serialNumber: string;
  uic: string;
  /** Číslo protokolu a č. hlásenia pre vozidlo – zadáva PM/admin, preberú ich protokoly vozidla */
  protocolNumber?: string;
  reportNumber?: string;
};
export type MeasuringDevice = { id: string; name: string; inventoryNumber: string };
export type NdtItem = { method: string; result?: 'OK' | 'NOK'; note?: string };
export type Answer = {
  fieldId: string;
  vehicleId?: string;
  value?: string | number | boolean;
  items?: NdtItem[];
  /** Riadok tabuľky: zadané hodnoty podľa ID stĺpca */
  cells?: Record<string, string | number>;
  result?: ResultValue;
  note?: string;
  photos?: string[];
  updatedAt: string;
  updatedBy?: string;
  /** Osobné číslo toho, kto bod vyplnil */
  updatedByPn?: string;
  /** ID používateľa, ktorý bod vyplnil */
  updatedById?: string;
};
export type ProtocolHistoryEntry = {
  id: string;
  action: 'created' | 'closed' | 'reopened' | 'submitted' | 'approved' | 'returned' | 'spot_checked' | 'assigned' | 'repeated' | 'upgraded';
  note?: string;
  createdAt: string;
  user?: string;
};
// ---------------------------------------------------------------- sprievodka opravy

/** Fáza kapitoly sprievodky – určuje, ktoré protokoly (podľa kategórie Vstup…/Výstup…) sa k riadku párujú. */
export type TravelerPhase = 'in' | 'out';
/** Riadok sprievodky – texty sú uložené tak, ako sú vo Worde (tlač), význam sa z nich odvodzuje pri zobrazení. */
export type TravelerRow = {
  /** Stabilné ID (z čísla riadku), bez bodiek */
  id: string;
  /** Číslo činnosti, napr. „51.3“; prázdne pri podriadku */
  number: string;
  activity: string;
  /** „Záznam číslo (príloha sprievodky)“ – kód protokolu, externý formulár, „-“ alebo text */
  record: string;
  /** „Vykonal, samokontrola“, napr. „PP-100%, 2312 / 100%, 2318“ */
  executor: string;
  /** „Kontroloval“, napr. „5%, 2300 / 5%, 2600“ */
  control: string;
  /** Poznámka namiesto činnosti (riadok „-“ vo Worde) */
  note?: boolean;
  /**
   * Vpisovací riadok: „Záznam“ je názov údaju (napr. „Predný č.“), do ktorého sa v sprievodke vpíše hodnota.
   * Bez nastavenia platí automaticky pre záznam končiaci „č.“; false = nikdy.
   */
  input?: boolean;
};
export type TravelerChapter = { id: string; number: string; name: string; phase?: TravelerPhase; rows: TravelerRow[] };
/** Šablóna sprievodky opravy vozidla alebo jednotky (travelerTemplates/{id}). */
export type TravelerTemplate = {
  id: string;
  code: string;
  name: string;
  kind: 'vehicle' | 'unit';
  /** Verzia šablóny z dňa (z Wordu) */
  effectiveDate?: string;
  /** Návrh sa v súpravách nezobrazuje; archivovaná tiež nie */
  status: 'draft' | 'active' | 'archived';
  /** Úvodné poznámky a legenda ([#], [?]…) */
  notes?: string[];
  chapters: TravelerChapter[];
  updatedAt: string;
  updatedBy?: string;
};
/** Podpis jedného políčka „Vykonal“ alebo „Kontroloval“. */
export type TravelerSign = Signature & { userId?: string; note?: string };
export type TravelerRowState = {
  /** PP / podmienený riadok: rozhodnutie majstra */
  decision?: 'perform' | 'skip';
  decidedBy?: TravelerSign;
  /** Podpisy „Vykonal“ podľa poradia časti (oddelené „/“) */
  done?: Record<string, TravelerSign>;
  /** Podpisy „Kontroloval“ (len povinné 100 % kontroly) podľa poradia časti */
  checked?: Record<string, TravelerSign>;
  /** Vpísaný údaj vpisovacieho riadku (napr. číslo podvozku) a kto ho vpísal */
  value?: { text: string; by: TravelerSign };
};
/** Vyplnená sprievodka (trainsets/{sid}/travelers/{templateId}__{vehicleId|unit}). */
export type TravelerInstance = {
  id: string;
  trainsetId: string;
  templateId: string;
  vehicleId?: string;
  templateSnapshot: TravelerTemplate;
  rows: Record<string, TravelerRowState>;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
};

/** Predchádzajúca verzia šablóny (templates/{id}/versions/{versionId}). */
export type TemplateVersion = {
  id: string;
  version: string;
  /** Kedy a kto túto verziu uložil (platila od) */
  savedAt: string;
  savedBy?: string;
  changeNote?: string;
  /** Kedy ju nahradila novšia verzia */
  replacedAt: string;
  template: Template;
};
/** Protokol je uložený v podkolekcii trainsets/{trainsetId}/protocols/{id}. */
export type ProtocolInstance = {
  id: string;
  trainsetId: string;
  templateId: string;
  /** Kópia šablóny v čase vytvorenia protokolu – neskoršie úpravy šablóny ho neovplyvnia. */
  templateSnapshot: Template | null;
  subjectType: SubjectType;
  vehicleId?: string;
  order: number;
  status: ProtocolStatus;
  protocolNumber: string;
  reportNumber: string;
  protocolType: string;
  measuringDevices: MeasuringDevice[];
  answers: Record<string, Answer>;
  history: ProtocolHistoryEntry[];
  createdAt: string;
  updatedAt: string;
  closedAt?: string;
  closedBy?: string;
  submittedAt?: string;
  submittedBy?: string;
  approvedAt?: string;
  approvedBy?: string;
  /** Poznámka kontrolóra pri vrátení protokolu na doplnenie */
  returnNote?: string;
  /** Potvrdenia kontrolných bodov TK podľa ID poľa */
  inspections?: Record<string, InspectionConfirm>;
  /** Protokol bol náhodne vybraný na výberovú kontrolu počas práce */
  spotCheckRequired?: boolean;
  /** Podpisy: skúšku vykonal a vyhodnotil / skúšku kontroloval / doklad kontroloval */
  signatures?: { performed?: Signature; spotCheck?: Signature; approved?: Signature };
  /** Všetci, ktorí skúšku vykonali (viac profesií) – doplní sa pri odovzdaní/uzatvorení */
  performers?: Signature[];
  /** Pracovníci, ktorým majster protokol pridelil */
  assignees?: PersonRef[];
  assignedAt?: string;
  assignedBy?: string;
  /** NOK v protokole tejto kategórie bráni odovzdaniu súpravy (prevzaté z kategórie pri vytvorení) */
  nokNotAllowed?: boolean;
  /** Schvaľuje majster namiesto TK (prevzaté z kategórie pri vytvorení, napr. vstupné kontroly) */
  approver?: 'tk' | 'foreman';
  /** Opakovaná skúška: ID pôvodného protokolu */
  repeatOf?: string;
  /** Pôvodný protokol bol nahradený opakovanou skúškou s týmto ID */
  repeatedBy?: string;
};
export type InspectionConfirm = { by: string; at: string };
export type Signature = { name: string; personalNumber?: string; at: string };
/** Ľahký prehľad protokolu uložený priamo v dokumente súpravy pre zoznamy a priebeh. */
export type ProtocolSummary = {
  id: string;
  templateId: string;
  templateCode: string;
  templateName: string;
  templateMissing?: boolean;
  vehicleId?: string;
  order: number;
  status: ProtocolStatus;
  nok: number;
  protocolNumber: string;
  reportNumber?: string;
  /** Kategória (druh protokolu) */
  protocolType?: string;
  groupId?: string;
  /** Všetky skupiny protokolu (hlavná + ďalšie profesie) */
  groupIds?: string[];
  /** Schvaľovanie: podľa šablóny (TK), alebo „foreman“ = potvrdzuje majster */
  approval?: ApprovalMode | 'foreman';
  /** Mená a ID pridelených pracovníkov (so skupinou) */
  assignees?: PersonRef[];
  /** Pracovné skupiny, ktoré majú v protokole body */
  pointGroups?: string[];
  nokNotAllowed?: boolean;
  /** Výberová kontrola TK: vylosovaná (pending) / potvrdená (done) */
  spotCheck?: 'pending' | 'done';
  repeatOf?: string;
  repeatedBy?: string;
  /** Protokol bol vrátený kontrolórom a čaká na doplnenie */
  returned?: boolean;
  /** Čaká na výberovú kontrolu majstrom/kontrolórom */
  spotCheckPending?: boolean;
  updatedAt: string;
};
export type Trainset = {
  id: string;
  name: string;
  customer: string;
  orderNumber: string;
  orderTypes: string[];
  orderScopes: string[];
  ecmF2: string;
  series: string;
  status: 'active' | 'review' | 'closed';
  vehicles: VehicleIdentity[];
  protocolIndex: Record<string, ProtocolSummary>;
  createdAt: string;
  updatedAt: string;
};
export type TrainsetMeta = Omit<Trainset, 'id' | 'protocolIndex' | 'createdAt' | 'updatedAt'>;

/** Cieľ položky balíka: označenie typu vozidla (HV5, VV5…, z číselníka) alebo „UNIT“ = celá jednotka. */
export type PackageTarget = string;

/** Typ vozidla z číselníka (typové označenie výrobcu), napr. HV5 – Hnací vozeň, predpona kódu protokolov 660.8. */
export type VehicleTypeDef = { code: string; name: string; codePrefix?: string };
/** Typ jednotky (rad) a jej zloženie – poradie vozidiel; samostatné vozidlo = jednotka s jedným vozidlom. */
export type UnitTypeDef = { series: string; name?: string; vehicles: string[] };
export type VehicleCatalog = { vehicleTypes: VehicleTypeDef[]; unitTypes: UnitTypeDef[] };
export type ProtocolPackageItem = { id: string; templateId: string; target: PackageTarget; required: boolean; order: number };
export type ProtocolPackage = {
  id: string;
  code: string;
  name: string;
  series: string;
  status: 'draft' | 'active' | 'archived';
  items: ProtocolPackageItem[];
  updatedAt: string;
};

export type FindingPriority = 'critical' | 'high' | 'medium' | 'low';
/** „Overené“ bolo zlúčené s „Uzatvorené“ – staré záznamy so stavom verified sa čítajú ako closed. */
export type FindingStatus = 'new' | 'assigned' | 'fixed' | 'rejected' | 'closed';
export type FindingPhotoField = 'beforePhotos' | 'afterPhotos';
export type FindingHistoryEntry = {
  id: string;
  action: FindingStatus | 'created' | 'edited' | 'assessed' | 'reassigned' | 'verified';
  note?: string;
  createdAt: string;
  user?: string;
  userId?: string;
};
export type Finding = {
  id: string;
  number: string;
  labelNumber: string;
  trainsetId: string;
  vehicleId?: string;
  /** Pracovná skupina zodpovedná za opravu */
  groupId?: string;
  location: string;
  category: string;
  description: string;
  priority: FindingPriority;
  status: FindingStatus;
  beforePhotos: string[];
  repairDescription: string;
  afterPhotos: string[];
  /** ID používateľa, ktorému je oprava pridelená */
  assignedTo?: string;
  assignedToName?: string;
  /** Technické posúdenie a navrhované riešenie (pracovník TPV) */
  technicalAssessment?: string;
  proposedSolution?: string;
  assessedBy?: string;
  assessedAt?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  createdById?: string;
  history: FindingHistoryEntry[];
};

export type Role = 'worker' | 'foreman' | 'head_foreman' | 'inspector' | 'project_manager' | 'tpv' | 'admin';
export type AppUser = {
  id: string;
  name: string;
  role: Role;
  active: boolean;
  /** SHA-256 odtlačok PIN-u; pilotná ochrana proti omylu, nie bezpečnostný mechanizmus */
  pinHash?: string;
  /** Používateľovi už bola ponúknutá možnosť nastaviť si PIN (pri prvom prihlásení) */
  pinPrompted?: boolean;
  /** Osobné číslo (tlač „Os. č.“) */
  personalNumber?: string;
  /** Pracovné skupiny používateľa; bez skupiny vidí všetko */
  groupIds?: string[];
  /**
   * Čo smie potvrdzovať v sprievodke opravy (nastavuje admin): kľúče z TRAVELER_RIGHTS a ďalšie označenia
   * zo stĺpcov Vykonal / Kontroloval (napr. „1600“). Nenastavené = predvolené podľa role.
   */
  travelerRights?: string[];
  createdAt: string;
  updatedAt: string;
};
export type WorkGroup = { id: string; name: string; active: boolean; createdAt: string; updatedAt: string };
