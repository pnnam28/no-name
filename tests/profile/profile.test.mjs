import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const source_root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(path.join(process.env.AUTH_TEST_DEPENDENCY_ROOT || source_root, 'package.json'));
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const sample = { id: 'user-uuid', username: 'user123', display_name: 'Name', status: 'active', avatar_properties: { existing: ['unchanged'] } };
let sequence = 0;
globalThis.__profile_tests ??= new Map();
async function harness() {
  const id = String(sequence++);
  const context = { calls: [], puts: [], picker_canceled: false, size: 1024, deleted: 0, states: [], effects: [], cursor: 0, request: async () => sample, put_ok: true, permission: { granted: true, canAskAgain: true, accessPrivileges: 'all' }, requested_permission: null, permission_requests: [], picker_calls: 0, settings_calls: 0, settings_fail: false };
  globalThis.__profile_tests.set(id, context);
  const prefix = `const c = globalThis.__profile_tests.get(${JSON.stringify(id)});\n`;
  const url = source => 'data:text/javascript;base64,' + Buffer.from(source + `\n// ${id}`).toString('base64');
  const client = url(prefix + `export class ApiError extends Error { constructor(status, code) { super('API'); this.status=status; this.code=code; } } export async function request(p,o) { c.calls.push({path:p,options:o}); return c.request(p,o); }`);
  const native = url(prefix + `import React from ${JSON.stringify(pathToFileURL(require.resolve('react')).href)};
    export const Platform={OS:'ios'},StyleSheet={create:v=>v};export const Linking={openSettings:async()=>{c.settings_calls++;if(c.settings_fail)throw Error('settings');}};
    export const View=({children})=>React.createElement('div',null,children);
    export const ScrollView=View,KeyboardAvoidingView=View;
    export const Text=({children})=>React.createElement('span',null,children);
    export const ActivityIndicator=()=>React.createElement('span',null,'SPINNER');
    export const TextInput=({value,accessibilityLabel,editable})=>React.createElement('input',{'aria-label':accessibilityLabel,defaultValue:value,disabled:editable===false});
    export const Image=({accessibilityLabel})=>React.createElement('span',null,accessibilityLabel);
    export const Pressable=({children,disabled})=>React.createElement('button',{disabled},children);
  `);
  const hooks = url(prefix + `export function useState(initial){const n=c.cursor++;if(!(n in c.states))c.states[n]=typeof initial==='function'?initial():initial;return[c.states[n],v=>{c.states[n]=typeof v==='function'?v(c.states[n]):v;}];} export function useRef(initial){return useState(()=>({current:initial}))[0];} export function useEffect(f){c.effects.push(f);}`);
  const picker = url(prefix + `export async function getMediaLibraryPermissionsAsync(){return c.permission;}export async function requestMediaLibraryPermissionsAsync(writeOnly){c.permission_requests.push(writeOnly);return c.requested_permission??c.permission;}export async function launchImageLibraryAsync(){c.picker_calls++;return c.picker_canceled?{canceled:true,assets:null}:{canceled:false,assets:[{uri:'file:///original.png'}]};}`);
  const manipulator = url(`export const SaveFormat={JPEG:'jpeg'};export const ImageManipulator={manipulate:()=>({renderAsync:async()=>({saveAsync:async()=>({uri:'file:///prepared.jpg'})})})};`);
  const filesystem = url(prefix + `export class File{constructor(uri){this.uri=uri;this.exists=true;}get size(){return c.size;}delete(){c.deleted++;this.exists=false;}}`);
  const network = url(prefix + `export async function fetch(u,o){c.puts.push({url:u,options:o});return{ok:c.put_ok};}`);
  const cache = new Map();
  async function load(relative){
    if(cache.has(relative))return cache.get(relative);
    let source=ts.transpileModule(await readFile(path.join(source_root,relative),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX}}).outputText;
    const replacements={
      './ProfileProvider':url(prefix + `export function useProfile(){return c.profile_value;}`),
      './client':client,'@/backend/api/client':client,'react-native':native,'react':hooks,
      'react/jsx-runtime':pathToFileURL(require.resolve('react/jsx-runtime')).href,
      '@/hooks/use-theme':url(`export function useTheme(){return{text:'#000',text_secondary:'#555',background:'#fff',background_element:'#eee',background_selected:'#ddd'};}export function useThemeTokens(){return{mode:'light',is_dark:false,colors:{background:'#fff',surface:'#fff',surface_subtle:'#eee',text_primary:'#000',text_muted:'#555',border:'#ddd',accent:'#c9643b',accent_ink:'#fff',accent_soft:'#f6e6df',success:'#4e6b50',success_soft:'#e5efe6',destructive:'#c24141',destructive_soft:'#f9e6e6',scrim:'rgba(0,0,0,0.4)'},spacing:{xs:4,sm:8,md:12,lg:16,xl:20,xxl:24,xxxl:32},radius:{chip:12,input:12,button:16,card:18,sheet:24,full:999}}};`),
      'expo-image-picker':picker,'expo-image-manipulator':manipulator,'expo-file-system':filesystem,'expo/fetch':network,
      '@/components/ui/CenteredDialog':url('export function CenteredDialog({children}){return children;}'),
      '@/components/GlobeBackdrop':url('export function GlobeBackdrop(){return null;}'),
      '@/components/ui/PrimaryButton':url(`import React from ${JSON.stringify(pathToFileURL(require.resolve('react')).href)};export function PrimaryButton({label,disabled,busy}){return React.createElement('button',{disabled:disabled||busy},label);}`),
    };
    for(const match of [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].reverse()){
      const specifier=match[1];let target=replacements[specifier];
      if(specifier==='@/backend/api/users')target=(await load('src/backend/api/users.ts')).url;
      if(specifier==='./avatar-upload')target=(await load('src/profile/avatar-upload.ts')).url;
      if(!target)throw Error('Unexpected import '+specifier);
      const start=match.index+match[0].indexOf(specifier);
      source=source.slice(0,start)+target+source.slice(start+specifier.length);
    }
    const module_url=url(source);const result={url:module_url,module:await import(module_url)};cache.set(relative,result);return result;
  }
  return {context,load,ApiError:(await import(client)).ApiError,dispose:()=>globalThis.__profile_tests.delete(id)};
}
async function run(action){const h=await harness();try{await action(h);}finally{h.dispose();}}
const flush=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));};
function find(node,predicate){if(!node||typeof node!=='object')return null;if(predicate(node))return node;for(const child of [node.props?.children].flat(Infinity)){const result=find(child,predicate);if(result)return result;}return null;}

test('PROFILE-01 exact endpoints, auth flags and allowed fields',()=>run(async h=>{
 const {users_api}= (await h.load('src/backend/api/users.ts')).module;
 await users_api.getMe();assert.equal(h.context.calls.at(-1).path,'/users/me');
 await users_api.createProfile('user123','Name');assert.deepEqual(h.context.calls.at(-1).options.body,{username:'user123',display_name:'Name'});
 await users_api.updateDisplayName('');assert.deepEqual(h.context.calls.at(-1).options.body,{display_name:''});
 await users_api.getUser('uuid &other');assert.equal(h.context.calls.at(-1).path,'/users/user?user_id=uuid%20%26other');
 h.context.request=async()=>({url:'https://storage.example/signed'});
 assert.equal(await users_api.getMyAvatar(),'https://storage.example/signed');await users_api.getAvatarUploadUrl();await users_api.getUserAvatar('uuid');
 assert(h.context.calls.every(x=>x.options.authenticated===true));
}));
test('PROFILE-02 malformed profile and signed URLs rejected',()=>run(async h=>{
 const {users_api}= (await h.load('src/backend/api/users.ts')).module;
 for(const value of [{...sample,id:1},{...sample,status:null},{id:'1',username:'user123',display_name:'Name'}]){h.context.request=async()=>value;await assert.rejects(users_api.getMe(),e=>e.name==='ProfileError');}
 h.context.request=async()=>({url:'javascript:alert(1)'});await assert.rejects(users_api.getMyAvatar(),e=>e.name==='ProfileError');
}));
test('PROFILE-03 avatar properties preserved including null',()=>run(async h=>{
 const {users_api}= (await h.load('src/backend/api/users.ts')).module;
 await users_api.validateAvatarUpload(sample.avatar_properties);assert.deepEqual(h.context.calls.at(-1).options.body,sample.avatar_properties);
 await users_api.validateAvatarUpload(null);assert.equal(h.context.calls.at(-1).options.body,null);
 await assert.rejects(users_api.validateAvatarUpload(undefined));
}));
test('AVATAR-01 JPEG prepared, size checked, oversize cache cleaned',()=>run(async h=>{
 const avatar=(await h.load('src/profile/avatar-upload.ts')).module;
 const upload=await avatar.chooseAvatar();assert.equal(upload.uri,'file:///prepared.jpg');assert.equal(upload.uploaded,false);
 h.context.size=5*1024*1024+1;await assert.rejects(avatar.chooseAvatar(),e=>e.name==='AvatarError');assert.equal(h.context.deleted,1);
 h.context.picker_canceled=true;assert.equal(await avatar.chooseAvatar(),null);
}));
test('AVATAR-02 PUT has JPEG bytes and no app Authorization; confirm metadata unchanged',()=>run(async h=>{
 h.context.request=async p=>p.endsWith('upload-url')?{url:'https://storage.example/put'}:sample;
 const avatar=(await h.load('src/profile/avatar-upload.ts')).module;
 const upload=await avatar.chooseAvatar();assert.deepEqual(await avatar.uploadAvatar(upload,sample.avatar_properties),sample);
 const put=h.context.puts[0];assert.equal(put.options.method,'PUT');assert.deepEqual(put.options.headers,{'Content-Type':'image/jpeg'});assert.equal(put.options.credentials,'omit');assert.equal(put.options.body,upload.file);
 assert.deepEqual(h.context.calls.at(-1).options.body,sample.avatar_properties);
}));
test('AVATAR-03 failed PUT reuses signed URL; expired URL is replaced',()=>run(async h=>{
 h.context.request=async p=>p.endsWith('upload-url')?{url:'https://storage.example/put'}:sample;
 const avatar=(await h.load('src/profile/avatar-upload.ts')).module;const upload=await avatar.chooseAvatar();h.context.put_ok=false;
 await assert.rejects(avatar.uploadAvatar(upload,null));h.context.put_ok=true;await avatar.uploadAvatar(upload,null);
 assert.equal(h.context.calls.filter(c=>c.path.endsWith('upload-url')).length,1);
 upload.expires_at=Date.now()-1;await avatar.uploadAvatar(upload,null);assert.equal(h.context.calls.filter(c=>c.path.endsWith('upload-url')).length,2);
}));
test('AVATAR-04 lost confirmation is uncertain; manual retry does not repeat PUT',()=>run(async h=>{
 let fail=true;h.context.request=async p=>{if(p.endsWith('upload-url'))return{url:'https://storage.example/put'};if(fail)throw new h.ApiError(400);return sample;};
 const avatar=(await h.load('src/profile/avatar-upload.ts')).module;const upload=await avatar.chooseAvatar();
 await assert.rejects(avatar.uploadAvatar(upload,null),e=>e.confirmation_uncertain===true);assert.equal(upload.uploaded,true);
 fail=false;await avatar.uploadAvatar(upload,null);assert.equal(h.context.puts.length,1);
}));
async function screen(h,request,props={}) {
 h.context.request=request;
 const {users_api,profileErrorMessage}=(await h.load('src/backend/api/users.ts')).module;
 h.context.profile_value={profile:null,avatar_uri:null,loading:true,error:'',notice:'',cached:false,
   updateProfile(profile){this.profile=profile;},async saveConfirmedAvatar(){},
   async reload(){try{this.profile=await users_api.getMe();this.error='';}catch(error){if(error.status===404)this.profile=null;else this.error=profileErrorMessage(error);}finally{this.loading=false;}}};
 await h.context.profile_value.reload();
 const {ProfileScreen}=(await h.load('src/profile/ProfileScreen.tsx')).module;
 function render(){h.context.cursor=0;h.context.effects=[];return ProfileScreen({children:React.createElement('span',null,'ACCOUNT_CONTROLS'),...props});}
 let tree=render();h.context.effects.forEach(f=>f());await flush();tree=render();return{render,tree,html:renderToStaticMarkup(tree)};
}

test('UI-PROFILE-01 only GET me 404 opens creation, username and display name separate',()=>run(async h=>{
 const s=await screen(h,async()=>{throw new h.ApiError(404);});assert(s.html.includes('Create your profile'));assert(s.html.includes('Username'));assert(s.html.includes('Display name'));assert(s.html.includes('ACCOUNT_CONTROLS'));
}));
test('UI-PROFILE-02 network failure shows Retry instead of create form',()=>run(async h=>{
 const s=await screen(h,async()=>{throw new h.ApiError(0,'NETWORK_ERROR');});assert(s.html.includes('Retry profile'));assert(!s.html.includes('Create your profile'));
}));
test('UI-PROFILE-03 validation blocks invalid username and creation sends separate display name',()=>run(async h=>{
 const s=await screen(h,async()=>{throw new h.ApiError(404);});let tree=s.tree;
 find(tree,n=>n.props?.accessibilityLabel==='Username').props.onChangeText('bad');tree=s.render();find(tree,n=>n.props?.label==='Create profile').props.onPress();await flush();assert.equal(h.context.calls.filter(c=>c.path.endsWith('create-profile')).length,0);
 tree=s.render();find(tree,n=>n.props?.accessibilityLabel==='Username').props.onChangeText('user123');find(tree,n=>n.props?.accessibilityLabel==='Display name').props.onChangeText('Separate name');
 h.context.request=async()=>({...sample,display_name:'Separate name'});tree=s.render();find(tree,n=>n.props?.label==='Create profile').props.onPress();await flush();assert.deepEqual(h.context.calls.find(c=>c.path.endsWith('create-profile')).options.body,{username:'user123',display_name:'Separate name'});
}));
test('UI-PROFILE-04 existing profile has read-only username and editable display name',()=>run(async h=>{
 const s=await screen(h,async()=>sample);find(s.tree,n=>n.props?.label==='Edit profile').props.onPress();s.tree=s.render();assert.equal(find(s.tree,n=>n.props?.accessibilityLabel==='Username').props.editable,false);assert.equal(find(s.tree,n=>n.props?.accessibilityLabel==='Display name').props.editable,true);assert(renderToStaticMarkup(s.tree).includes('Choose a photo'));
}));
test('UI-PROFILE-05 creation conflict loads existing profile',()=>run(async h=>{
 let existing=false;const s=await screen(h,async p=>{if(p.endsWith('create-profile')){existing=true;throw new h.ApiError(409);}if(existing)return sample;throw new h.ApiError(404);});
 find(s.tree,n=>n.props?.accessibilityLabel==='Username').props.onChangeText('user123');const tree=s.render();find(tree,n=>n.props?.label==='Create profile').props.onPress();await flush();assert(renderToStaticMarkup(s.render()).includes('Your existing profile was loaded.'));
}));


test('PERMISSION-01 granted permission proceeds without requesting again',()=>run(async h=>{
 const avatar=(await h.load('src/profile/avatar-upload.ts')).module;
 assert(await avatar.chooseAvatar());assert.equal(h.context.picker_calls,1);assert.deepEqual(h.context.permission_requests,[]);assert.equal(h.context.calls.length,0);
}));
test('PERMISSION-02 limited access is accepted even when granted is false',()=>run(async h=>{
 h.context.permission={granted:false,canAskAgain:false,accessPrivileges:'limited'};
 const avatar=(await h.load('src/profile/avatar-upload.ts')).module;
 assert(await avatar.chooseAvatar());assert.equal(h.context.picker_calls,1);assert.deepEqual(h.context.permission_requests,[]);
}));
test('PERMISSION-03 request read access only when allowed to ask again',()=>run(async h=>{
 h.context.permission={granted:false,canAskAgain:true,accessPrivileges:'none'};h.context.requested_permission={granted:true,canAskAgain:true,accessPrivileges:'all'};
 const avatar=(await h.load('src/profile/avatar-upload.ts')).module;
 assert(await avatar.chooseAvatar());assert.deepEqual(h.context.permission_requests,[false]);assert.equal(h.context.picker_calls,1);
}));
test('PERMISSION-04 denied request stops before picker and all upload API calls',()=>run(async h=>{
 h.context.permission={granted:false,canAskAgain:true,accessPrivileges:'none'};
 const avatar=(await h.load('src/profile/avatar-upload.ts')).module;
 await assert.rejects(avatar.chooseAvatar(),e=>e instanceof avatar.AvatarPermissionError&&!e.can_open_settings);
 assert.deepEqual(h.context.permission_requests,[false]);assert.equal(h.context.picker_calls,0);assert.equal(h.context.calls.length,0);assert.equal(h.context.puts.length,0);
}));
test('PERMISSION-05 cannot ask again requires Settings and never prompts',()=>run(async h=>{
 h.context.permission={granted:false,canAskAgain:false,accessPrivileges:'none'};
 const avatar=(await h.load('src/profile/avatar-upload.ts')).module;
 await assert.rejects(avatar.chooseAvatar(),e=>e.can_open_settings===true);assert.deepEqual(h.context.permission_requests,[]);assert.equal(h.context.picker_calls,0);assert.equal(h.context.calls.length,0);
}));
test('PERMISSION-06 picker cancellation never creates an upload URL',()=>run(async h=>{
 h.context.picker_canceled=true;const avatar=(await h.load('src/profile/avatar-upload.ts')).module;
 assert.equal(await avatar.chooseAvatar(),null);assert.equal(h.context.calls.length,0);assert.equal(h.context.puts.length,0);
}));
test('PERMISSION-07 Settings action renders after permanent denial and handles opening failure',()=>run(async h=>{
 const s=await screen(h,async()=>sample);h.context.permission={granted:false,canAskAgain:false,accessPrivileges:'none'};
 find(s.tree,n=>n.props?.accessibilityLabel==='Change avatar').props.onPress();await flush();let tree=s.render();
 const settings=find(tree,n=>n.props?.label==='Open photo settings');assert(settings);h.context.settings_fail=true;settings.props.onPress();await flush();
 assert.equal(h.context.settings_calls,1);assert(renderToStaticMarkup(s.render()).includes('Unable to open Settings'));assert.equal(h.context.picker_calls,0);
}));


test('ONBOARDING-01 existing profile proceeds without requiring an avatar',()=>run(async h=>{
 let complete=0;await screen(h,async()=>({...sample,avatar_properties:null}),{onboarding:true,onComplete(){complete++;}});
 assert.equal(complete,1);
}));
test('ONBOARDING-02 profile fetch failure never opens the map',()=>run(async h=>{
 let complete=0;const s=await screen(h,async()=>{throw new h.ApiError(503);},{onboarding:true,onComplete(){complete++;}});
 assert.equal(complete,0);assert(s.html.includes('Retry profile'));assert(!s.html.includes('Username'));
}));
test('ONBOARDING-03 creation leads to optional avatar and skip never uploads',()=>run(async h=>{
 let complete=0;const s=await screen(h,async()=>{throw new h.ApiError(404);},{onboarding:true,onComplete(){complete++;}});
 find(s.tree,n=>n.props?.accessibilityLabel==='Username').props.onChangeText('user123');
 find(s.tree,n=>n.props?.accessibilityLabel==='Display name').props.onChangeText('Jamie');
 h.context.request=async()=>sample;
 find(s.render(),n=>n.props?.label==='Continue').props.onPress();await flush();
 assert.equal(complete,0);const tree=s.render();assert(renderToStaticMarkup(tree).includes('Add a photo'));
 find(tree,n=>n.props?.label==='Skip for now').props.onPress();assert.equal(complete,1);
 assert.equal(h.context.puts.length,0);assert.equal(h.context.permission_requests.length,0);
}));
