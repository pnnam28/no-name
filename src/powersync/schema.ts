import { column, Schema, Table } from '@powersync/react-native';
// OR: import { column, Schema, Table } from '@powersync/react-native';

const user_references = new Table(
  {
    // id column (text) is automatically included
    reference: column.text
  },
  { indexes: {} }
);

const trip = new Table(
  {
    // id column (text) is automatically included
    image_cover_key: column.text,
    created_time: column.text,
    ended_time: column.text,
    trip_name: column.text,
    privacy: column.text
  },
  { indexes: {} }
);

const trip_members = new Table(
  {
    // id column (text) is automatically included
    trip_id: column.text,
    user_id: column.text,
    role: column.text
  },
  { indexes: {} }
);

const trip_content_card = new Table(
  {
    // id column (text) is automatically included
    owner_id: column.text,
    trip_id: column.text,
    privacy: column.text,
    meta_data: column.text
  },
  { indexes: {} }
);

const trip_content_files = new Table(
  {
    // id column (text) is automatically included
    content_id: column.text,
    storage_key: column.text,
    upload_time: column.text,
    last_modify_time: column.text,
    meta_data: column.text,
    upload_status: column.text,
    file_type: column.text,
    mime_type: column.text
  },
  { indexes: {} }
);

export const AppSchema = new Schema({
  user_references,
  trip,
  trip_members,
  trip_content_card,
  trip_content_files
});

export type Database = (typeof AppSchema)['types'];
