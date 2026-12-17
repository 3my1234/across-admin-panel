(function(root){
 'use strict';
 const definitions={
  super_admin:{label:'Super Admin',description:'Full administration, staff access and final payout approval.',tabs:['overview','providers','service-moderation','product-moderation','jobs','subscriptions','promotions','xp-withdrawals','admins','support','community','analytics','complaints','waitlist','launch','merchant-fulfillments','orders','transactions']},
  catalog_admin:{label:'Marketplace Admin (broad)',description:'Legacy combined marketplace moderation and support access.',tabs:['overview','providers','service-moderation','product-moderation','jobs','subscriptions','promotions','merchant-fulfillments','orders','transactions','support','community','analytics','complaints']},
  support_admin:{label:'Support',description:'Customer/provider support tickets and replies. No payout or staff management.',tabs:['support']},
  moderation_admin:{label:'Moderation lead',description:'All review work: provider verification, listing approval, chat reports, safety holds and complaints.',tabs:['providers','service-moderation','product-moderation','jobs','community','complaints']},
  verification_admin:{label:'Provider verification',description:'Reviews provider documents: approve, reject or ask for a new document, and follows up with the provider. Sees only the Providers page.',tabs:['providers']},
  listings_admin:{label:'Listings review',description:'Approves or rejects services, products and job posts before customers see them.',tabs:['service-moderation','product-moderation','jobs']},
  safety_admin:{label:'Safety and complaints',description:'Chat reports, safety holds and customer complaints.',tabs:['community','complaints']},
  finance_admin:{label:'Finance',description:'Withdrawal preparation/rejection and transaction records. Super Admin confirms completed payouts.',tabs:['xp-withdrawals','transactions']},
  ads_admin:{label:'Advertising',description:'Promoted-listing performance reports. Campaign editing is not enabled yet.',tabs:['promotions']}
 };
 const api={definitions,tabs:role=>[...(definitions[role]?.tabs||[])],label:role=>definitions[role]?.label||'Unknown role'};
 root.AtlAdminRoles=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
