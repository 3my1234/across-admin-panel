const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('provider-admin.js','utf8');
let checkbox={checked:false},requests=[],feedback=[],prompts=0;
const row={dataset:{providerReviewOpen:'provider'},isConnected:true,querySelector:()=>checkbox,querySelectorAll:()=>[]};
const owners=new WeakMap();owners.set(row,'synthetic-admin');
const scope={providerReviewOwners:owners,providerReviewData:new WeakMap(),state:{token:'synthetic-admin'},$:()=>row,prompt:()=>{prompts++;return 'Reviewed';},providerFeedback:(...values)=>feedback.push(values),loadProviderDocuments:async()=>{},renderDocumentWorkspace(){},request:async(url,options)=>requests.push({url,options})};
vm.createContext(scope);
vm.runInContext(source.slice(source.indexOf('  const documentNames='),source.indexOf('  function renderProviderQueue()')),scope);
vm.runInContext(source.slice(source.indexOf('  async function reviewDocument('),source.indexOf('  async function moderateProvider(')),scope);
(async()=>{
 const required=['drivers_license','driver_face','driver_vehicle','driver_plate','vehicle_registration'];
 let data={required_documents:required,items:required.map((kind,i)=>({id:String(i),document_type:kind,status:'approved',expires_on:kind==='drivers_license'?'2099-01-01':null}))};
 assert.equal(scope.documentReviewModel(data).ready,true);assert.equal(scope.documentReviewModel(data).approved,5);
 assert.equal(scope.documentReviewModel({...data,items:data.items.slice(0,4)}).ready,false,'missing registration blocks provider approval');
 assert.equal(scope.documentReviewModel({...data,items:[{...data.items[0],status:'pending'},...data.items]}).ready,false,'latest pending replacement cannot use an older approval');
 assert.equal(scope.documentReviewModel({...data,items:[{...data.items[0],expires_on:'2020-01-01'},...data.items.slice(1)]}).rows[0].status,'expired');
 assert.equal(scope.documentReviewModel({required_documents:['government_id'],items:data.items.slice(0,1)}).ready,true,'current approved licence also satisfies ordinary provider ID');
 assert.equal(scope.documentReviewModel({required_documents:[],items:[]}).ready,false,'missing server checklist fails closed');
 await scope.reviewDocument('provider','doc','approved');assert.equal(requests.length,0);assert.equal(prompts,0);assert.equal(feedback.length,1);
 checkbox.checked=true;await scope.reviewDocument('provider','doc','approved');assert.equal(requests[0].options.body.evidence_confirmed,true);assert.equal(requests[0].options.body.status,'approved');
 checkbox.checked=false;await scope.reviewDocument('provider','doc','rejected');assert.equal(requests.at(-1).options.body.status,'rejected');
 row.dataset.reviewBusy='true';await scope.reviewDocument('provider','doc','approved');assert.equal(requests.length,2,'no overlapping review');delete row.dataset.reviewBusy;
 scope.state.token='different-admin';await scope.reviewDocument('provider','doc','rejected');assert.equal(requests.length,2,'stale review cannot mutate another session');
 console.log('Driver evidence admin review passed: role checklist, latest replacement, expiry, licence-as-ID, fail-closed provider approval, explicit evidence confirmation, rejection, single-flight and account scoping.');
})().catch(error=>{console.error(error);process.exitCode=1;});

const legacySource=require('node:fs').readFileSync('provider-admin.js','utf8');
const legacyFn=legacySource.slice(legacySource.indexOf('function documentReviewModel(data)'),legacySource.indexOf('function renderProviderQueue()'));
const reviewModel=new Function(legacyFn+';return documentReviewModel;')();
const oldKinds=['drivers_license','driver_vehicle','driver_plate'];
const oldData={required_documents:oldKinds,items:oldKinds.map(document_type=>({document_type,status:'approved'}))};
assert.equal(reviewModel(oldData).ready,false);
assert.equal(reviewModel({...oldData,legacy_driver_screening:true}).ready,true);
assert.equal(reviewModel({...oldData,legacy_driver_screening:true,items:[...oldData.items.slice(1),{document_type:'drivers_license',status:'rejected'}]}).ready,false);

// Vehicle details: shown with the driver's documents, approved only after comparing photos.
{
  const source=require('fs').readFileSync('provider-admin.js','utf8');
  const start=source.indexOf('const vehicleTypeNames'),end=source.indexOf('async function reviewVehicle');
  const section=new Function('escapeHtml','reviewBadge',source.slice(start,end)+';return vehicleReviewSection;')(v=>String(v).replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`),status=>`[${status}]`);
  assert.equal(section('p',{is_driver:false}),'','not for other providers');
  assert.match(section('p',{is_driver:true,vehicle_review:{vehicle:null,required_to_go_online:true}}),/cannot go online until they add them/);
  assert.match(section('p',{is_driver:true,vehicle_review:{vehicle:null,required_to_go_online:false}}),/approved earlier and can still go online/);
  const html=section('p',{is_driver:true,vehicle_review:{vehicle:{vehicle_type:'minivan',make_model:'<b>Sienna</b>',colour:'Silver',plate_number:'ABC 123 DE',status:'pending',review_notes:''}}});
  assert.match(html,/Minivan \/ Bus/);assert.match(html,/ABC 123 DE/);assert.ok(!html.includes('<b>Sienna'),'escaped');assert.match(html,/data-review-vehicle="approved" >/);assert.match(html,/Ask driver to correct/);
  assert.match(section('p',{is_driver:true,vehicle_review:{vehicle:{vehicle_type:'saloon',make_model:'Corolla',colour:'Red',plate_number:'XYZ 1',status:'approved',review_notes:''}}}),/data-review-vehicle="approved" disabled/);
  console.log('Vehicle details review passed.');
}
