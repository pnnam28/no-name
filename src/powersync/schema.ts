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
  {
    indexes: {
      created_time: ['created_time'],
    },
  }
);

const trip_members = new Table(
  {
    // id column (text) is automatically included
    trip_id: column.text,
    user_id: column.text,
    role: column.text
  },
  {
    indexes: {
      trip_id: ['trip_id'],
      user_id: ['user_id'],
    },
  }
);

const trip_content_card = new Table(
  {
    // id column (text) is automatically included
    owner_id: column.text,
    trip_id: column.text,
    privacy: column.text,
    meta_data: column.text
  },
  {
    indexes: {
      trip_id: ['trip_id'],
      owner_id: ['owner_id'],
    },
    trackPrevious: { columns: ['trip_id'] },
  }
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
  {
    indexes: {
      content_id: ['content_id'],
      upload_status: ['upload_status'],
    },
    trackPrevious: { columns: ['content_id'] },
  }
);

export const AppSchema = new Schema({
  user_references,
  trip,
  trip_members,
  trip_content_card,
  trip_content_files
});

export type Database = (typeof AppSchema)['types'];
