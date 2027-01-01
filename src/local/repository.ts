export interface SqlExecutor {
    execAsync(sql: string): Promise<void>;
    runAsync(sql: string, ...params: (string | number | null)[]): Promise<{
        changes: number;
    }>;
    getAllAsync<T>(sql: string, ...params: (string | number | null)[]): Promise<T[]>;
    getFirstAsync<T>(sql: string, ...params: (string | number | null)[]): Promise<T | null>;
}
export interface SqlDatabase extends SqlExecutor {
    withExclusiveTransactionAsync(task: (tx: SqlExecutor) => Promise<void>): Promise<void>;
}
export interface Trip {
    id: string;
    owner_id: string;
    name: string;
    start_date: string | null;
    end_date: string | null;
    created_at: string;
    updated_at: string;
    local_version: number;
    deleted_at: string | null;
    memory_count?: number;
    image_cover_key?: string | null;
}
export interface Memory {
    id: string;
    trip_id: string;
    owner_id: string;
    caption: string;
    file_name: string;
    source: 'library' | 'camera';
    captured_at: string | null;
    latitude: number | null;
    longitude: number | null;
    created_at: string;
    updated_at: string;
    local_version: number;
  deleted_at: string | null;
  upload_status:string|null
}
export interface FriendRequest {
    id: string;
    username: string;
    status: 'queued' | 'canceled';
    local_version: number;
    updated_at: string;
}
export interface LocalNotice {
    id: string;
    title: string;
    body: string;
    trip_id: string | null;
    created_at: string;
    read_at: string | null;
}
export interface TripInvite {
    id: string;
    trip_id: string;
    username: string;
}
export interface TrackPoint {
    id: string;
    trip_id: string;
    latitude: number;
    longitude: number;
    accuracy: number | null;
    altitude: number | null;
    speed: number | null;
    recorded_at: string;
}
export interface PendingWrite {
    id: string;
    entity_type: string;
    entity_id: string;
    operation: string;
    local_version: number;
    payload: string;
    created_at: string;
}
export interface PhotoDraft {
    trip_id: string;
    memory_id: string | null;
    source: 'library' | 'camera';
    caption: string;
}
export const local_schema = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS profiles(scope TEXT PRIMARY KEY, user_id TEXT NOT NULL, username TEXT NOT NULL, display_name TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS trips(scope TEXT NOT NULL,id TEXT NOT NULL,owner_id TEXT NOT NULL,name TEXT NOT NULL,start_date TEXT,end_date TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,local_version INTEGER NOT NULL DEFAULT 1,deleted_at TEXT,PRIMARY KEY(scope,id));
CREATE TABLE IF NOT EXISTS memories(scope TEXT NOT NULL,id TEXT NOT NULL,trip_id TEXT NOT NULL,owner_id TEXT NOT NULL,caption TEXT NOT NULL,file_name TEXT NOT NULL,source TEXT NOT NULL CHECK(source IN ('library','camera')),captured_at TEXT,latitude REAL,longitude REAL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,local_version INTEGER NOT NULL DEFAULT 1,deleted_at TEXT,PRIMARY KEY(scope,id),FOREIGN KEY(scope,trip_id) REFERENCES trips(scope,id));
CREATE TABLE IF NOT EXISTS trip_invites(scope TEXT NOT NULL,id TEXT NOT NULL,trip_id TEXT NOT NULL,username TEXT NOT NULL,PRIMARY KEY(scope,id),UNIQUE(scope,trip_id,username),FOREIGN KEY(scope,trip_id) REFERENCES trips(scope,id));
CREATE TABLE IF NOT EXISTS friend_requests(scope TEXT NOT NULL,id TEXT NOT NULL,username TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('queued','canceled')),local_version INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL,PRIMARY KEY(scope,id),UNIQUE(scope,username));
CREATE TABLE IF NOT EXISTS notices(scope TEXT NOT NULL,id TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,trip_id TEXT,created_at TEXT NOT NULL,read_at TEXT,PRIMARY KEY(scope,id));
CREATE TABLE IF NOT EXISTS outbox(scope TEXT NOT NULL,id TEXT NOT NULL,entity_type TEXT NOT NULL,entity_id TEXT NOT NULL,operation TEXT NOT NULL,local_version INTEGER NOT NULL,payload TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(scope,id),UNIQUE(scope,entity_type,entity_id,local_version));
CREATE TABLE IF NOT EXISTS photo_drafts(scope TEXT PRIMARY KEY,trip_id TEXT NOT NULL,memory_id TEXT,source TEXT NOT NULL,caption TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS user_settings(scope TEXT NOT NULL,key TEXT NOT NULL,value TEXT,updated_at TEXT NOT NULL,PRIMARY KEY(scope,key));
CREATE TABLE IF NOT EXISTS track_points(scope TEXT NOT NULL,id TEXT NOT NULL,trip_id TEXT NOT NULL,latitude REAL NOT NULL,longitude REAL NOT NULL,accuracy REAL,altitude REAL,speed REAL,recorded_at TEXT NOT NULL,PRIMARY KEY(scope,id));
CREATE INDEX IF NOT EXISTS track_points_by_trip ON track_points(scope,trip_id,recorded_at);
CREATE INDEX IF NOT EXISTS memories_by_trip ON memories(scope,trip_id,deleted_at);
CREATE INDEX IF NOT EXISTS outbox_by_account ON outbox(scope,created_at);
PRAGMA user_version = 1;
`;
export function validateUsername(username: string): string {
    const clean = username.trim().replace(/^@/, '');
    if (!/^[A-Za-z0-9]{6,10}$/.test(clean))
        throw new Error('Username must contain 6–10 letters or numbers.');
    return clean;
}
export function validateDates(start: string, end: string) {
    const parse = (value: string, end_of_day = false): number | null => {
        if (!value) return null;
        const legacy_date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
        const date = legacy_date
            ? new Date(Number(legacy_date[1]), Number(legacy_date[2]) - 1, Number(legacy_date[3]))
            : new Date(value);
        if (legacy_date && (date.getFullYear() !== Number(legacy_date[1]) || date.getMonth() !== Number(legacy_date[2]) - 1 || date.getDate() !== Number(legacy_date[3]))) return Number.NaN;
        if (end_of_day && legacy_date) date.setHours(23, 59, 59, 999);
        return date.getTime();
    };
    const start_time = parse(start);
    const end_time = parse(end, true);
    if (start && Number.isNaN(start_time) || end && Number.isNaN(end_time))
        throw new Error('Choose a valid start and end date and time.');
    if (end && !start)
        throw new Error('Add a start date before an end date.');
    if (start && end && end_time! < start_time!)
        throw new Error('End date and time must be after the start date and time.');
}
export class TripRepository {
    private queue: Promise<unknown> = Promise.resolve();
    private revision = 0;
    private listeners = new Set<() => void>();
    constructor(private db: SqlDatabase, readonly scope: string, readonly user_id: string, private newId: () => string, private now: () => string = () => new Date().toISOString()) { }
    subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
    getRevision = () => this.revision;
    private write<T>(action: (tx: SqlExecutor) => Promise<T>): Promise<T> {
        const operation = this.queue.then(async () => {
            let result!: T;
            await this.db.withExclusiveTransactionAsync(async (tx) => { result = await action(tx); });
            this.revision++;
            this.listeners.forEach(listener => { try {
                listener();
            }
            catch { /* A UI subscriber cannot undo a committed save. */ } });
            return result;
        });
        this.queue = operation.catch(() => undefined);
        return operation;
    }
    private async enqueue(tx: SqlExecutor, entity_type: string, entity_id: string, operation: string, local_version: number, payload: unknown) {
        await tx.runAsync('INSERT INTO outbox(scope,id,entity_type,entity_id,operation,local_version,payload,created_at) VALUES(?,?,?,?,?,?,?,?)', this.scope, this.newId(), entity_type, entity_id, operation, local_version, JSON.stringify(payload), this.now());
    }
    private async notice(tx: SqlExecutor, title: string, body: string, trip_id: string | null) {
        await tx.runAsync('INSERT INTO notices(scope,id,title,body,trip_id,created_at) VALUES(?,?,?,?,?,?)', this.scope, this.newId(), title, body, trip_id, this.now());
    }
    private async ownedTrip(tx: SqlExecutor, id: string): Promise<Trip> {
        const trip = await tx.getFirstAsync<Trip>('SELECT * FROM trips WHERE scope=? AND id=? AND deleted_at IS NULL', this.scope, id);
        if (!trip || trip.owner_id !== this.user_id)
            throw new Error('This trip is not available in your account.');
        return trip;
    }
    listTrips() { return this.db.getAllAsync<Trip>('SELECT t.*, (SELECT COUNT(*) FROM memories m WHERE m.scope=t.scope AND m.trip_id=t.id AND m.deleted_at IS NULL) AS memory_count FROM trips t WHERE t.scope=? AND t.deleted_at IS NULL ORDER BY t.created_at DESC', this.scope); }
    getTrip(id: string) { return this.db.getFirstAsync<Trip>('SELECT * FROM trips WHERE scope=? AND id=? AND deleted_at IS NULL', this.scope, id); }
    listMemories(trip_id: string) { return this.db.getAllAsync<Memory>('SELECT m.* FROM memories m JOIN trips t ON m.scope=t.scope AND m.trip_id=t.id WHERE m.scope=? AND m.trip_id=? AND m.deleted_at IS NULL AND t.deleted_at IS NULL ORDER BY m.created_at DESC', this.scope, trip_id); }
    getMemory(id: string) { return this.db.getFirstAsync<Memory>('SELECT m.* FROM memories m JOIN trips t ON m.scope=t.scope AND m.trip_id=t.id WHERE m.scope=? AND m.id=? AND m.deleted_at IS NULL AND t.deleted_at IS NULL', this.scope, id); }
    listInvites(trip_id: string) { return this.db.getAllAsync<TripInvite>('SELECT * FROM trip_invites WHERE scope=? AND trip_id=?', this.scope, trip_id); }
    listRequests() { return this.db.getAllAsync<FriendRequest>('SELECT * FROM friend_requests WHERE scope=? AND status=? ORDER BY updated_at DESC', this.scope, 'queued'); }
    listNotices() { return this.db.getAllAsync<LocalNotice>('SELECT * FROM notices WHERE scope=? ORDER BY created_at DESC', this.scope); }
    listPending() { return this.db.getAllAsync<PendingWrite>('SELECT * FROM outbox WHERE scope=? ORDER BY created_at', this.scope); }
    async saveOwnProfile(username: string, display_name: string) {
        return this.write(tx => tx.runAsync('INSERT INTO profiles(scope,user_id,username,display_name,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(scope) DO UPDATE SET username=excluded.username,display_name=excluded.display_name,updated_at=excluded.updated_at', this.scope, this.user_id, username, display_name, this.now()));
    }
    async createTrip(input: {
        id: string;
        name: string;
        start_date: string;
        end_date: string;
        invitees: string[];
    }) {
        const name = input.name.trim();
        if (!name)
            return Promise.reject(new Error('Give your trip a name.'));
        validateDates(input.start_date, input.end_date);
        const invitees = [...new Set(input.invitees.map(validateUsername))];
        return this.write(async (tx) => {
            const existing = await tx.getFirstAsync<Trip>('SELECT * FROM trips WHERE scope=? AND id=?', this.scope, input.id);
            if (existing) {
                if (existing.deleted_at)
                    throw new Error('This trip was deleted.');
                return existing;
            }
            const date = this.now();
            const trip: Trip = { id: input.id, owner_id: this.user_id, name, start_date: input.start_date || null, end_date: input.end_date || null, created_at: date, updated_at: date, local_version: 1, deleted_at: null };
            await tx.runAsync('INSERT INTO trips(scope,id,owner_id,name,start_date,end_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)', this.scope, trip.id, trip.owner_id, name, trip.start_date, trip.end_date, date, date);
            await this.enqueue(tx, 'trip', trip.id, 'create', 1, trip);
            for (const username of invitees) {
                const id = this.newId();
                await tx.runAsync('INSERT INTO trip_invites(scope,id,trip_id,username) VALUES(?,?,?,?)', this.scope, id, trip.id, username);
                await this.enqueue(tx, 'trip_invite', id, 'create', 1, { id, trip_id: trip.id, username });
            }
            await this.notice(tx, 'Trip saved on this phone', `${name} is private to you. Sharing is not connected yet.`, trip.id);
            return trip;
        });
    }
    async updateTrip(id: string, name: string, start_date: string, end_date: string) {
        if (!name.trim())
            return Promise.reject(new Error('Give your trip a name.'));
        validateDates(start_date, end_date);
        return this.write(async (tx) => {
            const previous = await this.ownedTrip(tx, id);
            const next = { ...previous, name: name.trim(), start_date: start_date || null, end_date: end_date || null, updated_at: this.now(), local_version: previous.local_version + 1 };
            await tx.runAsync('UPDATE trips SET name=?,start_date=?,end_date=?,updated_at=?,local_version=? WHERE scope=? AND id=?', next.name, next.start_date, next.end_date, next.updated_at, next.local_version, this.scope, id);
            await this.enqueue(tx, 'trip', id, 'update', next.local_version, next);
        });
    }
    async saveMemory(input: {
        id: string;
        trip_id: string;
        caption: string;
        file_name: string;
        source: 'library' | 'camera';
        captured_at: string | null;
        latitude: number | null;
        longitude: number | null;
    }) {
        if (!/^[a-f0-9-]+\.(jpg|mp4|mov|m4v)$/i.test(input.file_name))
            return Promise.reject(new Error('Invalid local memory media filename.'));
        if ((input.latitude === null) !== (input.longitude === null) || (input.latitude !== null && (!Number.isFinite(input.latitude) || Math.abs(input.latitude) > 90)) || (input.longitude !== null && (!Number.isFinite(input.longitude) || Math.abs(input.longitude) > 180)))
            return Promise.reject(new Error('Choose a valid location.'));
        return this.write(async (tx) => {
            await this.ownedTrip(tx, input.trip_id);
            const previous = await tx.getFirstAsync<Memory>('SELECT * FROM memories WHERE scope=? AND id=?', this.scope, input.id);
            if (previous && (previous.owner_id !== this.user_id || previous.trip_id !== input.trip_id || previous.deleted_at))
                throw new Error('Only the owner can edit this memory.');
            const date = this.now();
            const next: Memory = { ...input, owner_id: this.user_id, created_at: previous?.created_at ?? date, updated_at: date, local_version: (previous?.local_version ?? 0) + 1, deleted_at: null, upload_status: previous?.upload_status ?? null };
            await tx.runAsync('INSERT INTO memories(scope,id,trip_id,owner_id,caption,file_name,source,captured_at,latitude,longitude,created_at,updated_at,local_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(scope,id) DO UPDATE SET caption=excluded.caption,file_name=excluded.file_name,source=excluded.source,captured_at=excluded.captured_at,latitude=excluded.latitude,longitude=excluded.longitude,updated_at=excluded.updated_at,local_version=excluded.local_version', this.scope, next.id, next.trip_id, this.user_id, next.caption, next.file_name, next.source, next.captured_at, next.latitude, next.longitude, next.created_at, date, next.local_version);
            await this.enqueue(tx, 'memory', next.id, previous ? 'update' : 'create', next.local_version, next);
            await tx.runAsync('DELETE FROM photo_drafts WHERE scope=? AND trip_id=?', this.scope, input.trip_id);
            await this.notice(tx, 'Memory saved on this phone', 'Your photo is stored locally. It has not been uploaded.', input.trip_id);
            return next;
        });
    }
    deleteMemory(id: string) {
        return this.write(async (tx) => {
            const memory = await tx.getFirstAsync<Memory>('SELECT * FROM memories WHERE scope=? AND id=? AND deleted_at IS NULL', this.scope, id);
            if (!memory || memory.owner_id !== this.user_id)
                throw new Error('Only the owner can delete this memory.');
            await this.ownedTrip(tx, memory.trip_id);
            const date = this.now();
            const version = memory.local_version + 1;
            await tx.runAsync('UPDATE memories SET deleted_at=?,updated_at=?,local_version=? WHERE scope=? AND id=?', date, date, version, this.scope, id);
            await this.enqueue(tx, 'memory', id, 'delete', version, { id, deleted_at: date });
        });
    }
    deleteTrip(id: string) {
        return this.write(async (tx) => {
            const trip = await this.ownedTrip(tx, id);
            const date = this.now();
            const version = trip.local_version + 1;
            await tx.runAsync('UPDATE trips SET deleted_at=?,updated_at=?,local_version=? WHERE scope=? AND id=?', date, date, version, this.scope, id);
            await tx.runAsync('DELETE FROM photo_drafts WHERE scope=? AND trip_id=?', this.scope, id);
            await this.enqueue(tx, 'trip', id, 'delete', version, { id, deleted_at: date });
        });
    }
    async queueFriendRequest(username: string, own_username: string) {
        const clean = validateUsername(username);
        if (clean.toLowerCase() === own_username.toLowerCase())
            return Promise.reject(new Error('That is your own username.'));
        return this.write(async (tx) => {
            const previous = await tx.getFirstAsync<FriendRequest>('SELECT * FROM friend_requests WHERE scope=? AND username=? COLLATE NOCASE', this.scope, clean);
            if (previous?.status === 'queued')
                return previous;
            const id = previous?.id ?? this.newId();
            const version = (previous?.local_version ?? 0) + 1;
            const date = this.now();
            await tx.runAsync('INSERT INTO friend_requests(scope,id,username,status,local_version,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(scope,id) DO UPDATE SET status=excluded.status,local_version=excluded.local_version,updated_at=excluded.updated_at', this.scope, id, clean, 'queued', version, date);
            await this.enqueue(tx, 'friend_request', id, 'create', version, { id, username: clean });
            await this.notice(tx, 'Friend request saved', `Request for @${clean} is saved on this phone, not sent.`, null);
        });
    }
    cancelFriendRequest(id: string) {
        return this.write(async (tx) => {
            const previous = await tx.getFirstAsync<FriendRequest>('SELECT * FROM friend_requests WHERE scope=? AND id=?', this.scope, id);
            if (!previous || previous.status === 'canceled')
                return;
            // No request was transmitted. Cancel its pending local intent instead of pretending a server cancellation.
            await tx.runAsync('UPDATE friend_requests SET status=?,local_version=?,updated_at=? WHERE scope=? AND id=?', 'canceled', previous.local_version + 1, this.now(), this.scope, id);
            await tx.runAsync('DELETE FROM outbox WHERE scope=? AND entity_type=? AND entity_id=?', this.scope, 'friend_request', id);
        });
    }
    async addAnnouncementNotice(input: { id: string; title: string; body: string; created_at?: string }): Promise<boolean> {
        const existing = await this.db.getFirstAsync<{ id: string }>('SELECT id FROM notices WHERE scope=? AND id=?', this.scope, input.id);
        if (existing) {
            return false;
        }
        await this.write(tx => tx.runAsync(
            'INSERT OR IGNORE INTO notices(scope,id,title,body,trip_id,created_at) VALUES(?,?,?,?,NULL,?)',
            this.scope,
            input.id,
            input.title,
            input.body,
            input.created_at ?? this.now(),
        ));
        return true;
    }
    async addRealtimeNotice(input: { id: string; title: string; body: string; trip_id?: string | null; created_at?: string }): Promise<void> {
        await this.write(tx => tx.runAsync(
            'INSERT OR IGNORE INTO notices(scope,id,title,body,trip_id,created_at) VALUES(?,?,?,?,?,?)',
            this.scope,
            input.id,
            input.title,
            input.body,
            input.trip_id ?? null,
            input.created_at ?? this.now(),
        ));
    }
    markRead(id?: string) { return this.write(tx => id ? tx.runAsync('UPDATE notices SET read_at=? WHERE scope=? AND id=?', this.now(), this.scope, id) : tx.runAsync('UPDATE notices SET read_at=? WHERE scope=? AND read_at IS NULL', this.now(), this.scope)); }
    rememberPicker(draft: PhotoDraft) { return this.write(tx => tx.runAsync('INSERT INTO photo_drafts(scope,trip_id,memory_id,source,caption) VALUES(?,?,?,?,?) ON CONFLICT(scope) DO UPDATE SET trip_id=excluded.trip_id,memory_id=excluded.memory_id,source=excluded.source,caption=excluded.caption', this.scope, draft.trip_id, draft.memory_id, draft.source, draft.caption)); }
    getPickerDraft() { return this.db.getFirstAsync<PhotoDraft>('SELECT * FROM photo_drafts WHERE scope=?', this.scope); }
    clearPickerDraft() { return this.write(tx => tx.runAsync('DELETE FROM photo_drafts WHERE scope=?', this.scope)); }
    async getSetting(key: string): Promise<string | null> {
        const row = await this.db.getFirstAsync<{ value: string | null }>('SELECT value FROM user_settings WHERE scope=? AND key=?', this.scope, key);
        return row?.value ?? null;
    }
    setSetting(key: string, value: string | null) {
        if (value === null) {
            return this.deleteSetting(key);
        }
        return this.write(tx => tx.runAsync('INSERT INTO user_settings(scope,key,value,updated_at) VALUES(?,?,?,?) ON CONFLICT(scope,key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at', this.scope, key, value, this.now()));
    }
    deleteSetting(key: string) {
        return this.write(tx => tx.runAsync('DELETE FROM user_settings WHERE scope=? AND key=?', this.scope, key));
    }
    addTrackPoint(point: TrackPoint) {
        return this.write(tx => tx.runAsync('INSERT INTO track_points(scope,id,trip_id,latitude,longitude,accuracy,altitude,speed,recorded_at) VALUES(?,?,?,?,?,?,?,?,?)', this.scope, point.id, point.trip_id, point.latitude, point.longitude, point.accuracy, point.altitude, point.speed, point.recorded_at));
    }
    listTrackPoints(trip_id: string) {
        return this.db.getAllAsync<TrackPoint>('SELECT id,trip_id,latitude,longitude,accuracy,altitude,speed,recorded_at FROM track_points WHERE scope=? AND trip_id=? ORDER BY recorded_at ASC', this.scope, trip_id);
    }
    clearTrackPoints(trip_id: string) {
        return this.write(tx => tx.runAsync('DELETE FROM track_points WHERE scope=? AND trip_id=?', this.scope, trip_id));
    }
    async referencedFiles() {
        const rows = await this.db.getAllAsync<{
            file_name: string;
        }>('SELECT file_name FROM memories WHERE scope=?', this.scope);
        const pending = await this.listPending();
        for (const item of pending) {
            try {
                const payload = JSON.parse(item.payload);
                if (typeof payload.file_name === 'string')
                    rows.push({ file_name: payload.file_name });
            }
            catch { /* An invalid pending payload is not a reason to remove existing rows' files. */ }
        }
        return rows;
    }
}
