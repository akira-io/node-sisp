# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0-beta.7](https://github.com/akira-io/node-sisp/compare/v1.0.0-beta.6...v1.0.0-beta.7) (2026-12-17)

### Bug Fixes

- **config:** Normalize the base path so the generated URLs resolve ([4a58eab](https://github.com/akira-io/node-sisp/commit/4a58eab646c3c50dfcc93654becc7995120a4c17))
- **BREAKING** **http:** Mount the Nest controller at the configured basePath ([5245b5a](https://github.com/akira-io/node-sisp/commit/5245b5ad82aecbfbbf374b8d27d30399f302deea))
- **BREAKING** **callback:** Verify error responses with the error fingerprint function ([30b8cfc](https://github.com/akira-io/node-sisp/commit/30b8cfc9f9c65aef9206d9f6d2ff46b489647bc7))
- **BREAKING** **callback:** Carry the decline through the paths the first fix missed ([95546cb](https://github.com/akira-io/node-sisp/commit/95546cb3db561953a7b3b000f59ec26a38f48b3b))
- **http:** Refuse the old structuredErrorFrom argument instead of reporting no error ([a264400](https://github.com/akira-io/node-sisp/commit/a264400b469cba9ae3173d856f1f319b1748966e))
- **BREAKING** **config:** Honour per-merchant, per-user and metadata settings ([dc64381](https://github.com/akira-io/node-sisp/commit/dc6438140a8456a3ada6d416b6e464e358429d5f))
- **config:** Drop the backtracking slash trim from the base path ([0e2c60a](https://github.com/akira-io/node-sisp/commit/0e2c60a6e0bad9fe714778ee21ed88ca11aa7642))
- **BREAKING** **callback:** Withhold the status of a rejected callback ([c1d1500](https://github.com/akira-io/node-sisp/commit/c1d1500d4785ead9da08111294870ebdc4bc1a5c))
- **prisma:** Count the rate limit hit when a concurrent insert wins the race ([cdadd14](https://github.com/akira-io/node-sisp/commit/cdadd141643144bb3b1bc604051350546f1e606f))
- **BREAKING** **prisma:** Store transaction item metadata as a JSON document ([e3ea03b](https://github.com/akira-io/node-sisp/commit/e3ea03b8b7e4efc57dedab3712b71ff59c8ede76))
- **prisma:** Write an explicit null over callback_received_at ([49e45fe](https://github.com/akira-io/node-sisp/commit/49e45fed70d298dc62f44f2b66fe2cb0c772665d))
- **prisma:** Write SQL NULL for an absent item metadata and fail closed on rate limits ([fbe645b](https://github.com/akira-io/node-sisp/commit/fbe645b94a6ac3b0e4aaa3adb58e418557d42fbc))
- **storage:** Follow the cause chain when classifying database errors ([740e867](https://github.com/akira-io/node-sisp/commit/740e867618e3be44b4472a16e6b363f14c9425e7))
- **storage:** Scope the sqlite statement queue to the section that holds it ([21f77c6](https://github.com/akira-io/node-sisp/commit/21f77c60221d088088f1c5cc423085507ebe0251))
- **BREAKING** **http:** Rate limit refunds before authorizing them ([985e816](https://github.com/akira-io/node-sisp/commit/985e81630ea2438509517916b90dffe791c062ef))
- **BREAKING** **api:** Refuse to cancel refunded transactions ([a6f4ebb](https://github.com/akira-io/node-sisp/commit/a6f4ebbbdd7e678388dde2258d8cdd102369ab23))
- **BREAKING** **http:** Report stateful callback rejections and split side effect errors ([a28df91](https://github.com/akira-io/node-sisp/commit/a28df9164b4cedd42383abb05b57b41b321590ae))
- **http:** Keep the callback result route answering when the attempts table fails ([009ed49](https://github.com/akira-io/node-sisp/commit/009ed49211e5e8dc5cd4446b7375215ac91c1102))
- **cli:** Resolve the bundled schema path and reject non-numeric flags ([5c3a624](https://github.com/akira-io/node-sisp/commit/5c3a624950ce2bb6f6a7f4d4f3443d11b8863998))
- **package:** Publish types, licences and a working CLI build ([e730aa5](https://github.com/akira-io/node-sisp/commit/e730aa5fd9783262d5f5b2312e255c0ac5ded58d))
- **BREAKING** **http:** Stop the signed stateless result from faking a full error ([e090ebf](https://github.com/akira-io/node-sisp/commit/e090ebf295baafe62b41995ee707e10d8c66a97f))
- **rate-limit:** Read the locked row under the lock ([4f4c380](https://github.com/akira-io/node-sisp/commit/4f4c38056373e3db9e5dd0172b651e76342d6d9a))
- **storage:** Close the findings from the whole-branch review ([9b12491](https://github.com/akira-io/node-sisp/commit/9b12491d1697f438065f581850a78f03e296bdfa))
- **storage:** Store an envelope only when this cipher can read it ([51db1a3](https://github.com/akira-io/node-sisp/commit/51db1a304c7cbe061227edfe1e8892c2a7d50a1c))
- **storage:** Keep the transactions index within MySQL's key limit ([cef3428](https://github.com/akira-io/node-sisp/commit/cef3428c1f14ebab604ee169277f78c926f942fa))
- **refund:** Distinguish preparation from gateway confirmation ([9a4bbcf](https://github.com/akira-io/node-sisp/commit/9a4bbcf88e963784592a3c6c651ae1b6ca094e77))
- Reconcile pending transactions with callback codes ([18520fc](https://github.com/akira-io/node-sisp/commit/18520fc52898aad82e69ff2ae32bec2a7ace21d5))
- Retain provider receipts from verified callbacks ([501d57d](https://github.com/akira-io/node-sisp/commit/501d57d896fb89b5e0213371172b93483b7f2e30))
- Emit transaction events after reconciliation ([4205e71](https://github.com/akira-io/node-sisp/commit/4205e716055cc1eae297d0dd8e7fd98cf0d1201d))
- Honor driver outcomes and count only saved reconciliations ([4d7384c](https://github.com/akira-io/node-sisp/commit/4d7384cf67f70614b483f5c06acd26cb31d08a0a))
- Preserve unverified DCC callback metadata ([5476a51](https://github.com/akira-io/node-sisp/commit/5476a5175a7816cef2cde2a1156659753014e86e))
- Read the gateway recharge code in callbacks ([6e4d703](https://github.com/akira-io/node-sisp/commit/6e4d7035aca599953c1cb0f0a64a05aa99ba34a2))
- **callback:** Reject unsupported token lifecycle callbacks ([8e6cf7b](https://github.com/akira-io/node-sisp/commit/8e6cf7ba5c0b602c1a1c92cd9a8ac4f19ee04c68))
- Keep callback receipt tied to the effective attempt ([4823116](https://github.com/akira-io/node-sisp/commit/4823116da33011fe0f5d8cf87a5ead4c4ec7a984))
- **callback:** Keep reversal results out of payment settlement ([a5a009b](https://github.com/akira-io/node-sisp/commit/a5a009b16cd9979925c4cf10e79d3c01087b5e46))
- **knex:** Support MySQL timestamps and concurrent rate limits ([9252d17](https://github.com/akira-io/node-sisp/commit/9252d17cf0ec1f5a44e2feb9374e7826359061d1))
- **http:** Keep service references inside the stored columns ([99f81eb](https://github.com/akira-io/node-sisp/commit/99f81ebf59c557d7bc08feaf1d7669ebb23e0d33))
- **payments:** Refuse to sign a service payment without its references ([198c94c](https://github.com/akira-io/node-sisp/commit/198c94c8743bfafe70c8cd0673dcdbb7736263d4))
- **payments:** Recover service references stored before migration 0009 ([9823e7a](https://github.com/akira-io/node-sisp/commit/9823e7a23d6d929a4855d84e9e51258af633e0c2))
- **http:** Answer 400 when a replayed service payment has no reference ([a4e3251](https://github.com/akira-io/node-sisp/commit/a4e3251c2e0a2f2e3c82659ad0a773df0e2dc96a))
- **BREAKING** **sandbox:** Reject unknown outcome statuses ([3d40d82](https://github.com/akira-io/node-sisp/commit/3d40d828c7d037c195edeb41c7ed5b1ddfecadb2))
- **payments:** Send the stored token when a payment is retried ([09b3219](https://github.com/akira-io/node-sisp/commit/09b32198413e2e790ecf0151ad6fceba73025f81))
- Omit payment tokens from transaction outputs ([c3d0d91](https://github.com/akira-io/node-sisp/commit/c3d0d91b914c3ac803f28ad1dd357de3dbfcfdd1))
- **payments:** Normalise the transaction code once for validator and builder ([fc554c8](https://github.com/akira-io/node-sisp/commit/fc554c8183fa3baee3f3a9ea2e831907524fc1ab))
- **BREAKING** **http:** Answer an invalid service reference with the payment route contract ([b5cadb3](https://github.com/akira-io/node-sisp/commit/b5cadb3e054d40a41280d440890067adb73f36e8))
- **payments:** Store the service reference a retry recovers ([a9ee03a](https://github.com/akira-io/node-sisp/commit/a9ee03af02a512cdc6229dd596b9b814d25d4e3f))
- **storage:** Bound the lock wait of migration 0009 on PostgreSQL ([949ac4a](https://github.com/akira-io/node-sisp/commit/949ac4a3ca25c627446d8f0f01d5db91a847fa2b))
- **storage:** Bound 0009 on PostgreSQL when the runner opens no transaction ([6344c69](https://github.com/akira-io/node-sisp/commit/6344c6906c347e5b2662b7f908f1299268e792d1))
- Keep reversal results out of payment status helper ([05b7173](https://github.com/akira-io/node-sisp/commit/05b7173a0ff8c87cc9ef8f74cd9390430ec34684))
- **callback:** Bind a total reversal to the verifying POS ([75107e0](https://github.com/akira-io/node-sisp/commit/75107e0ae81f9d63ae1bf96e588e0cd07716d4d5))
- **callback:** Fail closed on reversals that reach payment matching ([1f8345f](https://github.com/akira-io/node-sisp/commit/1f8345f31a1c4f2e92a479c1e9414b6e1b4e3aa9))
- **callback:** Keep refunded payments settled against replayed callbacks ([4ce4554](https://github.com/akira-io/node-sisp/commit/4ce45549346f614dcb2004c63e1956d8c92877a7))
- **http:** Redirect every rejected reversal callback ([d0cb11a](https://github.com/akira-io/node-sisp/commit/d0cb11a2fae7fadc79a9a4264d6f6acca1e47431))
- **callback:** Keep a refunded payment refunded when an older attempt succeeds late ([47c8944](https://github.com/akira-io/node-sisp/commit/47c894401f6ed33aea585d79b0b3354900a850e0))
- **callback:** Never fail a settled payment on a details mismatch ([8bf9058](https://github.com/akira-io/node-sisp/commit/8bf9058265e7f052a52e0bda3d3e83de77db9d6f))
- **callback:** Lock the attempt before the transaction when failing a payment ([fa9afcc](https://github.com/akira-io/node-sisp/commit/fa9afcc8a558f96a8cc330226a320af6faa3e06e))
- Reject token lifecycle commands in payment requests ([7873036](https://github.com/akira-io/node-sisp/commit/787303676a2089aa6ae448eee63969559e56fd7a))
- Reject unsupported legacy token payment requests ([10d86b1](https://github.com/akira-io/node-sisp/commit/10d86b1af18dad6fc82ffb1e5b644970673cb28f))
- **BREAKING** **config:** Refuse token lifecycle transaction codes at startup ([7d4b698](https://github.com/akira-io/node-sisp/commit/7d4b6989e8989bdcdbf0135247e72c79b2ec5f7a))
- **errors:** Export UnsupportedTokenLifecyclePaymentError ([f4770c2](https://github.com/akira-io/node-sisp/commit/f4770c2637fd3207390cfda76eae5b211baf4421))
- **config:** Explain the token lifecycle refusal at startup ([e6d0dbf](https://github.com/akira-io/node-sisp/commit/e6d0dbfdc459a2abae984f1a6b25255e51882ff8))
- **fingerprints:** Tighten token enrollment response parsing ([2836427](https://github.com/akira-io/node-sisp/commit/2836427057887939da3273da53998f8b257e8fa9))
- **storage:** Refuse plaintext tokens in the tokens repository ([3157294](https://github.com/akira-io/node-sisp/commit/315729418502194b92a94fbd00a7da12d5968786))
- **tokens:** Cap the minimum token amount at the payment maximum ([462094f](https://github.com/akira-io/node-sisp/commit/462094f5a006a1d9a9c8010c16cb2a8cbe313f83))
- **tokens:** Trim the owner reference on enroll and lookup ([1967935](https://github.com/akira-io/node-sisp/commit/1967935033a5af7d69fe7f98e40493a2cd5d218b))
- **tokens:** Retry the enrollment identifiers on a collision ([fd82a1c](https://github.com/akira-io/node-sisp/commit/fd82a1c6fa9c14c4aca28c323984dd578de64fb3))
- **tokens:** Reject token callbacks outside the protocol ([f34387d](https://github.com/akira-io/node-sisp/commit/f34387da99f554cee61f5eabecdadb566ba21419))
- **tokens:** Settle a lost unique race as a duplicate enrollment ([8d25054](https://github.com/akira-io/node-sisp/commit/8d2505440482e121818dfaefc9dec41aed763cde))
- **tokens:** Give enrollment errors without a code a stable reason ([1fd6d07](https://github.com/akira-io/node-sisp/commit/1fd6d0712f3b63a7ef7f2bcfa7971c6fea8ff204))
- **tokens:** Keep user cancellation failures out of the response ([8f16270](https://github.com/akira-io/node-sisp/commit/8f16270bb4127672be1824f70281b6a7c349c4de))
- **tokens:** Cap the identifiers of rejected token callbacks ([5d6f212](https://github.com/akira-io/node-sisp/commit/5d6f212a61d5aa517435ce1747e73ed1fd733949))
- **tokens:** Bound the token maximum amount to the protocol size ([9a645d9](https://github.com/akira-io/node-sisp/commit/9a645d9d23ca6253d373553ae53cd677edfa4313))
- **tokens:** Name the storage key in the missing key error ([4562674](https://github.com/akira-io/node-sisp/commit/456267440939fc6a73adef7d9e2d4bd0d64a7aba))
- **tokens:** Report unparseable enrollment responses as malformed ([063fe99](https://github.com/akira-io/node-sisp/commit/063fe99a7bdf55abf9104d9c3a85a1daad3b6901))
- **fingerprints:** Fix the width of the token and timestamp in enrollment responses ([911fa45](https://github.com/akira-io/node-sisp/commit/911fa4548b4ca95f0946539482d6302724e9b79c))
- **storage:** Recompute the token lookup hash when rotating the key ([9cec2c6](https://github.com/akira-io/node-sisp/commit/9cec2c6b3765b13b109e962ec8b2927adee82dda))
- **storage:** Skip sisp_tokens when rotating a schema that lacks it ([1a28da5](https://github.com/akira-io/node-sisp/commit/1a28da5db569e8bedcab0796a6753dc3757d1971))
- **tokens:** Page listByOwner with a bounded limit and an id cursor ([a9f08d4](https://github.com/akira-io/node-sisp/commit/a9f08d4e1f6881ea8f45ea56cfa6c486472b0fa8))
- **storage:** Keep the token limit date as yyyy-MM-dd text ([42de1f8](https://github.com/akira-io/node-sisp/commit/42de1f8c571179ac93ee33151f6300763f8abe21))
- **storage:** Name the token owner index and align its timestamps on MySQL ([7727f08](https://github.com/akira-io/node-sisp/commit/7727f08d6e0df3e0fd7dc7a05b1bb647c78c7fb9))
- **tokens:** Drop the half cent of the token maximum amount ([fed758e](https://github.com/akira-io/node-sisp/commit/fed758eeaee2fb5bab3ab9f6bcdd3c93729d1722))
- **sandbox:** Refuse the service-payment outcome for a token enrollment ([53caa01](https://github.com/akira-io/node-sisp/commit/53caa018f05afc9164a067478d35f45095117c0e))
- **tokens:** Drop the usage counters from TokenSummary ([0d104af](https://github.com/akira-io/node-sisp/commit/0d104af9ed2d2d2238820ad01ae034c538193bfd))
- **storage:** Skip a missing sisp_tokens on Drizzle when rotating the key ([cb450b7](https://github.com/akira-io/node-sisp/commit/cb450b7f995fc80624ca2ecf7c4d63ed78373d44))
- **tokens:** Report an enrollment response without a PAN as malformed ([c87705c](https://github.com/akira-io/node-sisp/commit/c87705c671dd724260bcbac0d7e73e4c8252645d))
- **storage:** Hand out copies of the token lookup keys ([2d39481](https://github.com/akira-io/node-sisp/commit/2d394811eed04f0ceb0b3190f9db6c36236a293a))
- **storage:** Look up the Drizzle tokens table by its literal name ([f30e756](https://github.com/akira-io/node-sisp/commit/f30e756cbdcf103b2d52cfbc0ab45d54c6607511))
- **storage:** Resolve the Drizzle table check through the search path ([fe3ddef](https://github.com/akira-io/node-sisp/commit/fe3ddeffb97cd20b19402e10ce0e2cef2d2db256))
- **storage:** Resolve the knex table check through the search path ([27cb4ea](https://github.com/akira-io/node-sisp/commit/27cb4ea4d293de3dea75b5e7588dc7e46c2c4739))
- **tokens:** Require fixed-width identifiers on token requests ([6670464](https://github.com/akira-io/node-sisp/commit/6670464559e7d24abc1670873ca102e3d29b5551))
- **BREAKING** **payments:** Sign the token into token payment requests ([aee4c61](https://github.com/akira-io/node-sisp/commit/aee4c6195617d78244001ee0bea4aa5dd2390ff1))
- **payments:** Refuse a token cancellation not exactly zero ([6028a77](https://github.com/akira-io/node-sisp/commit/6028a77a68c1d4f1364e3ee2553977237ce60dad))
- **tokens:** Refuse a cancellation pair that is an enrollment pair ([041c417](https://github.com/akira-io/node-sisp/commit/041c417d1e00354e0063ebf12ec1858e1d86eb01))
- **tokens:** Give StoredTokenUnavailableError a neutral message ([7c10fa8](https://github.com/akira-io/node-sisp/commit/7c10fa8d915bc0819d593e52b9d16a85e47fbbb3))
- **tokens:** Require the token owner to cancel a stored token ([a31fa9e](https://github.com/akira-io/node-sisp/commit/a31fa9e207cd4fab7d82fd6b8d3a55cbb249a0e5))
- **tokens:** Treat a verified token cancellation as authoritative ([4a7bf94](https://github.com/akira-io/node-sisp/commit/4a7bf9475222493e2df760d642ec5eb273c37082))
- **tokens:** Check the request pair again under the row lock ([dfc76da](https://github.com/akira-io/node-sisp/commit/dfc76daa2d2b8bb0e2eb143e79304af31aad48fa))
- **tokens:** Settle a signed token response whatever its UserCancelled flag ([18d21e3](https://github.com/akira-io/node-sisp/commit/18d21e3efcee1ec9a9f62d7887cafbedb1f84362))
- **tokens:** Refuse an enrollment pair that is a cancellation pair ([a920b4c](https://github.com/akira-io/node-sisp/commit/a920b4ce6d9965e77ca6732b6ca326fa602ed5cc))
- **tokens:** Require fixed-width identifiers on cancellation requests ([9dace2c](https://github.com/akira-io/node-sisp/commit/9dace2c6c0af31f6fd8d20de11542d9dbceaa21b))
- **tokens:** Refuse the previous cancellation pair of the same token ([828cfbe](https://github.com/akira-io/node-sisp/commit/828cfbea425f4891b5aa53ee8912c4aa976d7caa))
- **storage:** Count refunded token payments ([e39a7a8](https://github.com/akira-io/node-sisp/commit/e39a7a81475c5c3276868c9f408011de3cfc4487))
- **BREAKING** **http:** Refuse tokens in payment form bodies ([478e769](https://github.com/akira-io/node-sisp/commit/478e7695912cbc084fc36a23b4aa4e0a5f59d24c))
- **callback:** Verify token payment responses with the documented formula ([bceb98e](https://github.com/akira-io/node-sisp/commit/bceb98ee2d9392dae83e13c917722a1b6de19c96))
- **payments:** Retry stored token payments from the token store ([9f66253](https://github.com/akira-io/node-sisp/commit/9f6625380ca1025658c2719566072f47117fdead))
- **BREAKING** **payments:** Keep the request fingerprint of token payments out of storage ([6db2f9e](https://github.com/akira-io/node-sisp/commit/6db2f9e26d3edd3e1f55e09f8a85062a6350a53c))
- **BREAKING** **storage:** Hand attempt adapters a request without the token ([b1ade8b](https://github.com/akira-io/node-sisp/commit/b1ade8b60b8264418201dfabdf55446f72a6771b))
- **tokens:** Refuse token payments a storage adapter unlinked ([e1a9864](https://github.com/akira-io/node-sisp/commit/e1a9864fa819caf07a2ae672eb68d7e291eaab41))
- **payments:** Check the configured point of sale on token retries ([1df7bd1](https://github.com/akira-io/node-sisp/commit/1df7bd1ceae392a755ff711534bf34fb10d774ab))
- **tokens:** Pay a stored token only in the point of sale currency ([fbcdc4b](https://github.com/akira-io/node-sisp/commit/fbcdc4b6f7236f2ec34bf53db36a569903fe6dd8))
- **callback:** Trust only what the Java formula of B signs ([77aaf73](https://github.com/akira-io/node-sisp/commit/77aaf7314d70eec30f79661fd6f3ccef1ea5bea1))
- **payments:** Keep the reversal signature in token transaction outputs ([3484ccd](https://github.com/akira-io/node-sisp/commit/3484ccde9d850a276b1529810499eb7e86cf9277))
- **tokens:** Sign an empty stored token currency as the POS currency ([8e3c71f](https://github.com/akira-io/node-sisp/commit/8e3c71feeb075e23e0ffdc1f6b18736b291d5a25))
- **payments:** Sign a blank payment currency as the POS currency ([399f26a](https://github.com/akira-io/node-sisp/commit/399f26a6f8b115fd7aac0071823996928f84b257))
- **payments:** Store the signed currency when retrying a payment ([aaaea91](https://github.com/akira-io/node-sisp/commit/aaaea910c7c52389f1b28da7b4c31ef6fcec267c))
- **BREAKING** **fingerprints:** Sign the entity code and reference number of payment requests ([dc6920c](https://github.com/akira-io/node-sisp/commit/dc6920c12305dedc8daa203b60a03df079dc5ae4))
- **fingerprints:** Read signed references as Long.parseLong does ([24b9956](https://github.com/akira-io/node-sisp/commit/24b995615c24f749d59fdb5116b8d2166a0ef7cf))
- **BREAKING** **tokens:** Claim token request pairs in one shared unique table ([4516a37](https://github.com/akira-io/node-sisp/commit/4516a3794af3497a8a71e8e5ff612bdacf2b320a))
- **BREAKING** **payments:** Store and retry the phone number of a recharge as sent ([e89dab3](https://github.com/akira-io/node-sisp/commit/e89dab38f698bb5148b0a95a119a1c0ba4d11f04))
- **BREAKING** **callback:** Reject callbacks that echo another service reference ([c80ad8f](https://github.com/akira-io/node-sisp/commit/c80ad8f85e111b28be6f22d2be2146078ba24568))
- **callback:** Anchor the service reference check on sent fields ([e3cc3fb](https://github.com/akira-io/node-sisp/commit/e3cc3fbc33e05cd3a0a9ec65c3572542a06f69c8))
- **callback:** Bound the echoed service reference fields ([003b845](https://github.com/akira-io/node-sisp/commit/003b8458e02250401288041b93f1f5d6ca8e7137))
- **storage:** Skip the 0008 index when postgres already has one ([dcd9bca](https://github.com/akira-io/node-sisp/commit/dcd9bcaba714018739b09874cd92f65a521db627))


### Code Refactoring

- **BREAKING** **storage:** Load the knex adapter lazily and drop Sisp.db ([6137065](https://github.com/akira-io/node-sisp/commit/61370651aea40ff1090e04405583d55180b37305))
- **payments:** Declare the service reference lengths once ([af83506](https://github.com/akira-io/node-sisp/commit/af83506917e403ee3c064c541f5b4479d0be16e6))
- **http:** Answer the retry limit pre-check through guardErrorResult ([a9c8db6](https://github.com/akira-io/node-sisp/commit/a9c8db674938404694421ec645d1125d345b2cfc))
- **refund:** Share the refund entry readers ([0ec1fc0](https://github.com/akira-io/node-sisp/commit/0ec1fc04514ac610bec7cf6795afa4420113f5ca))
- **callback:** Name the settled transaction statuses once ([48ca8df](https://github.com/akira-io/node-sisp/commit/48ca8dfb34b0368c34f327cd7be0bf8da8b2e5d5))
- **enums:** Keep token lifecycle message types out of the success list ([52967b6](https://github.com/akira-io/node-sisp/commit/52967b6044a70804300855f08cf79d68b1024a5c))
- **storage:** Share index naming between the knex and drizzle adapters ([9040162](https://github.com/akira-io/node-sisp/commit/9040162f9eff3bbda04a8f4c0787741982e732f0))
- **tokens:** Name the current key check in the token vault ([1c8267c](https://github.com/akira-io/node-sisp/commit/1c8267c5545f4d8af8131dcf968c79a02fe14339))
- **payments:** Extract request signing ([22ef73d](https://github.com/akira-io/node-sisp/commit/22ef73d734643cacc0093548ce33a7eea4988eb5))
- **tokens:** Keep the failed token changes with the token services ([b58584b](https://github.com/akira-io/node-sisp/commit/b58584bdb8543d41ec91f2c209ea6b562cb90935))
- **fingerprints:** Take pan_last4 from the fingerprint's PAN helper ([22255a1](https://github.com/akira-io/node-sisp/commit/22255a15941c7ee96b3155196787639fc829df33))
- **sandbox:** Share the tampered fingerprint and the random generator ([9995d60](https://github.com/akira-io/node-sisp/commit/9995d606bdcc94ddae1ab1d86c4760505398db6f))
- **tokens:** Carry the resolved request with its narrowed callback ([11eb33d](https://github.com/akira-io/node-sisp/commit/11eb33d6e7e852afd0efc1cea4f91e8fbf650faa))
- **tokens:** Rename the token settlement module ([72adb82](https://github.com/akira-io/node-sisp/commit/72adb82123465892e4af8f2b5d03c3ec9469a700))
- **tokens:** Name the credentials error after every token operation ([fa58e46](https://github.com/akira-io/node-sisp/commit/fa58e46197c548d48b1d62acb693010b5c77cc1f))
- **tokens:** Build the Cape Verde date from its parts ([e02f79e](https://github.com/akira-io/node-sisp/commit/e02f79e679992e346277bfd8c558c630aa2ecbd7))
- **tokens:** Use TokenCredentialsError for stored token payments ([ffdeae7](https://github.com/akira-io/node-sisp/commit/ffdeae71265fa649d38442cca142efca742702d7))
- **storage:** Name the token usage query after the statuses it counts ([45e7f32](https://github.com/akira-io/node-sisp/commit/45e7f32b8b025c576377fd0cc763d0da02ebda48))
- **payments:** Share the stored service reference and zero normaliser ([5f52616](https://github.com/akira-io/node-sisp/commit/5f526162656297d482e147c880a0914b55611567))


### Features

- **config:** Give transaction status polling its own per-IP limit ([6bd0cf6](https://github.com/akira-io/node-sisp/commit/6bd0cf6eaf20472d5b564b4241d746e1af6215e9))
- **BREAKING** **http:** Let the sandbox produce cancellations, tampered and real declines ([af85607](https://github.com/akira-io/node-sisp/commit/af8560745ded5f9a093c4b5024edfb167dc79ccf))
- **storage:** Add a Drizzle adapter for the SispStorage port ([8735622](https://github.com/akira-io/node-sisp/commit/87356223d8d7cd713a87f9523c41d9c962b8f640))
- **storage:** Purge request metadata past a retention window ([f6f9a5d](https://github.com/akira-io/node-sisp/commit/f6f9a5d92da3f00160ea311945e9ecf4999a6044))
- **storage:** Rotate the appKey without losing encrypted rows ([47e00e9](https://github.com/akira-io/node-sisp/commit/47e00e919424f9c2a3cbf7b18ffc673aaa822b10))
- **transactions:** Expose tokenized request metadata ([0646934](https://github.com/akira-io/node-sisp/commit/0646934ebf51105b5894b4e2ab8beee0214219e8))
- **http:** Validate service payment entity code and reference ([81ed763](https://github.com/akira-io/node-sisp/commit/81ed763e957476b1f553a2cb8b4cd32ae41c1ac1))
- **BREAKING** **storage:** Persist service payment entity code and reference ([9d175b7](https://github.com/akira-io/node-sisp/commit/9d175b7d7d3d6fd264defd2c081c950b14d5dcbf))
- **BREAKING** **storage:** Record whether a transaction request was tokenized ([290b6ad](https://github.com/akira-io/node-sisp/commit/290b6ada34e37128cbc1356eb16a7115ea1f6b0f))
- **transactions:** Name the payment operation from code and token ([b40954b](https://github.com/akira-io/node-sisp/commit/b40954b035d4d62715b230a75433348425ad6d92))
- **BREAKING** **callback:** Settle a confirmed total reversal as refunded ([a5895c2](https://github.com/akira-io/node-sisp/commit/a5895c2833227395608a7bf51a81efaeb6fefec6))
- **enums:** Export isTokenLifecycleMessageType ([e388143](https://github.com/akira-io/node-sisp/commit/e38814376fa1ea95ee5d551883c64b7934800ca1))
- **fingerprints:** Verify token enrollment responses ([8b78819](https://github.com/akira-io/node-sisp/commit/8b78819f5ac65a79c39de1ad19fa794f391da7be))
- **BREAKING** **storage:** Add the sisp_tokens table ([25dd51d](https://github.com/akira-io/node-sisp/commit/25dd51dd5a3540050060f3d392301adec8bd03dc))
- **BREAKING** **tokens:** Request a vinti4 token ([65d836e](https://github.com/akira-io/node-sisp/commit/65d836e10c4c89395bde2872ba3cc88cfb6738ff))
- **BREAKING** **storage:** Take the token vault keys from the storage adapter ([1134a3a](https://github.com/akira-io/node-sisp/commit/1134a3aaec013a44efd3a8e41c7e903554d01b52))
- **tokens:** Verify and settle token enrollment callbacks ([db02b3b](https://github.com/akira-io/node-sisp/commit/db02b3bc3ef8f64f0baf0ecebd26469a3642419a))
- **http:** Route token callbacks ([62a579d](https://github.com/akira-io/node-sisp/commit/62a579db4273845c9daa844f3050ed98590df047))
- **sandbox:** Simulate token enrollment ([d5cf7c0](https://github.com/akira-io/node-sisp/commit/d5cf7c0e4f9dd843867364a118a5f2a992dacca0))
- **tokens:** Refuse enrollment outside the default credentials ([b50d6a7](https://github.com/akira-io/node-sisp/commit/b50d6a7ef872ed1b4e39542b34dd6e3ecda1e916))
- **BREAKING** **storage:** Seal vinti4 tokens through a storage tokenCrypto port ([277b12c](https://github.com/akira-io/node-sisp/commit/277b12c3fa3d5ebe41326c974bb802290e81b8c7))
- **fingerprints:** Verify token cancellation responses ([1f1376f](https://github.com/akira-io/node-sisp/commit/1f1376fb61237b7b4cfbf31e9e9c8c39b8055976))
- **tokens:** Cancel a stored token ([141cf33](https://github.com/akira-io/node-sisp/commit/141cf33de9721f603b22513813b50e9c7753fe93))
- **tokens:** Settle token cancellation callbacks ([e828128](https://github.com/akira-io/node-sisp/commit/e828128caeaf9f82804a8e7b89de93d4538bc8f5))
- **sandbox:** Simulate token cancellation ([7f9ddf1](https://github.com/akira-io/node-sisp/commit/7f9ddf10e388d1993174d33bdfe4e3536987faa9))
- **tokens:** Sign a stale token cancellation again ([70041f5](https://github.com/akira-io/node-sisp/commit/70041f53103bbc59ad1f2da4f65ee82b21ba811f))
- **BREAKING** **storage:** Link transactions to stored tokens ([40a6b55](https://github.com/akira-io/node-sisp/commit/40a6b557343865c3d09c1296e79ff976c809bf86))
- **tokens:** Pay with a stored token ([6853b7c](https://github.com/akira-io/node-sisp/commit/6853b7c96109c7aac57b3013037aaa845d3cc10b))
- **callback:** Export verifiedCallbackPayload ([99d528f](https://github.com/akira-io/node-sisp/commit/99d528fd70233fadd40031b2caf95cfb9a50585f))

## [1.0.0-beta.6](https://github.com/akira-io/node-sisp/compare/v1.0.0-beta.5...v1.0.0-beta.6) (2026-09-08)

### Bug Fixes

- **BREAKING** **callback:** Verify callbacks before touching transaction state ([72e7fe4](https://github.com/akira-io/node-sisp/commit/72e7fe4f3eb64992b0ba9dd16b2e68965768e3ef))
- **http:** Rate limit transaction status lookups before authorizing them ([0500e7f](https://github.com/akira-io/node-sisp/commit/0500e7f355dd0e3327c0e1f330bf6788793132b0))


### Features

- **BREAKING** **http:** Bind idempotency keys to requests and harden stored data ([2a54d62](https://github.com/akira-io/node-sisp/commit/2a54d6262443224a938180b646fde4cacc15849c))

## [1.0.0-beta.5](https://github.com/akira-io/node-sisp/compare/v1.0.0-beta.4...v1.0.0-beta.5) (2026-08-05)

### Bug Fixes

- **prisma:** Correct nested-transaction handling, lock scope, and rate-limit atomicity ([bd79902](https://github.com/akira-io/node-sisp/commit/bd79902bd48095a97c15247d52caadb710cefc1f))
- **prisma:** Match shipped schema delegates and postgres lock placeholders ([d721b18](https://github.com/akira-io/node-sisp/commit/d721b18d1b69fb30bc18c921d01c3ed42b316d60))
- **callback:** Accept success callbacks that omit optional match fields ([9a01907](https://github.com/akira-io/node-sisp/commit/9a01907995fe48a1ee44e3ed41d8f469ab8fcd3f))
- **http:** Harden signed action URLs ([2abc9b0](https://github.com/akira-io/node-sisp/commit/2abc9b0e654de4404383e08f796cd800385c5460))
- **BREAKING** **callback:** Make the correlation claim atomic ([4a368b5](https://github.com/akira-io/node-sisp/commit/4a368b570dabed22f4f2a0814426b1fbf9f464f2))
- **stateless:** Fix nest module DI and fastify body parsing ([addc54e](https://github.com/akira-io/node-sisp/commit/addc54e208ddbab19d42157328d409cd04b78f9d))
- **http:** Emit callback events on the stateful callback route ([f090fe8](https://github.com/akira-io/node-sisp/commit/f090fe8beb399469f8191a02a63e8ea1710d62c9))
- **http:** Share UserCancelled parsing and expire the signed result url ([29fc9e7](https://github.com/akira-io/node-sisp/commit/29fc9e7edcc887d44a5f02f95e1742f2a6f0e592))
- **storage:** Stop the rate-limit migration aborting the postgres transaction ([e00be74](https://github.com/akira-io/node-sisp/commit/e00be74575c08f8b393756cf5284c15c90399abd))
- **callback:** Redirect the losing side of a duplicate callback correctly ([020e5bc](https://github.com/akira-io/node-sisp/commit/020e5bc3a58a335334bef2e3566acee93fe446cc))
- **BREAKING** **callback:** Distinguish authenticity from payment status in callback outcomes ([824005c](https://github.com/akira-io/node-sisp/commit/824005c17f793489e9bca0ab1aec7526191cb721))
- **callback:** Stop callback:verified firing twice on a stateful replay ([f5f9d07](https://github.com/akira-io/node-sisp/commit/f5f9d070a66e809c51550ef96bbf02a63e20c2fd))
- **config:** Widen SispDatabaseConnection to accept knex's provider function ([8bfc8fa](https://github.com/akira-io/node-sisp/commit/8bfc8fad6e93ed5ed33ad77988ded5906c005d1a))
- **callback:** Address minor findings from the final review ([1427245](https://github.com/akira-io/node-sisp/commit/142724545c22bcbafd2ba55135fd0ed4ae5d3089))
- **BREAKING** **http:** Gate UserCancelled callback:rejected on a real payment ([aea22fd](https://github.com/akira-io/node-sisp/commit/aea22fddea28b9103d2c67dd877efa5a6878184c))
- **http:** Tighten payment domain checks (#86) ([77e96dd](https://github.com/akira-io/node-sisp/commit/77e96dd153777f0757c9fc263da7b03fbc9aead3))
- **storage:** Preserve audit side effects ([9ee17a9](https://github.com/akira-io/node-sisp/commit/9ee17a9f01e2ffd47679ac6a09d00ba40189092c))
- **http:** Guard onEventListenerError calls against re-throws ([57724ec](https://github.com/akira-io/node-sisp/commit/57724ec6788616666c4e25b262b1a742d752b058))
- **http:** Guard onEventListenerError call sites after #88 extraction ([ef10165](https://github.com/akira-io/node-sisp/commit/ef1016561e5109492b9cdd2c6f57b1762458d41a))
- **api:** Harden public types ([104b051](https://github.com/akira-io/node-sisp/commit/104b0517007219e137774f46351c855d1cf3b25e))
- **http:** Read the cancellation identifiers SISP actually sends ([1cc195c](https://github.com/akira-io/node-sisp/commit/1cc195ce6455f71219845cae0ba824c54c13c244))


### Code Refactoring

- **storage:** Define ORM-neutral storage port ([be62dfe](https://github.com/akira-io/node-sisp/commit/be62dfe608f5b76ac9cea1503267d8c3ddfa02ee))
- **storage:** Move knex persistence behind KnexStorage ([46e18d5](https://github.com/akira-io/node-sisp/commit/46e18d5f6ead4346ef619e0ae4eb940481f81f53))
- **storage:** Build Sisp on the storage port ([3374405](https://github.com/akira-io/node-sisp/commit/3374405651f97839c35161bbe45644a6bd3b09bb))
- **storage:** Run application transactions through the port ([9aa626f](https://github.com/akira-io/node-sisp/commit/9aa626fef60aec766212a30bc980cc1bb9e46914))
- **storage:** Export the storage port and neutralize its types ([1262be3](https://github.com/akira-io/node-sisp/commit/1262be3b4e478d031656b2c0d19006d017ca9946))
- **config:** Split resolved config into shared and stateful halves ([04dac45](https://github.com/akira-io/node-sisp/commit/04dac45877f2f3b24aea7f417dbfee537479c7f5))
- **domain:** Centralise callback rejection reasons ([2585005](https://github.com/akira-io/node-sisp/commit/2585005225d10740cb9de83bc594a9f37fc933d0))
- **BREAKING** Drop the merchantId option ([14443eb](https://github.com/akira-io/node-sisp/commit/14443eb03a3ce17332a967c963920dfdb300138e))
- **BREAKING** Make knex an optional peer dependency ([26a3402](https://github.com/akira-io/node-sisp/commit/26a340235484d8af3eb4a0d654cc668579bac969))
- **config:** Extract rate limiting into its own module ([c0e8ac4](https://github.com/akira-io/node-sisp/commit/c0e8ac45a58792df04b72aaf4910709076c59cae))
- **BREAKING** Move the knex-typed surface to the ./knex subpath ([82e4e79](https://github.com/akira-io/node-sisp/commit/82e4e798c1c6bd76999efa5551fac91c25aec4f9))
- **http:** Extract the mode-independent sandbox handlers ([fdf6b83](https://github.com/akira-io/node-sisp/commit/fdf6b83de74af46fefef834c7be80f054eca1cc5))


### Features

- **storage:** Allow injecting a SispStorage into createSisp ([5d1ea7b](https://github.com/akira-io/node-sisp/commit/5d1ea7b8be63f27a6cda3a9f427a271a2108833b))
- **prisma:** Repositories and mappers for all nine entities ([1283750](https://github.com/akira-io/node-sisp/commit/1283750a8c93a069e9285903fc560f77e2323a58))
- **prisma:** Wire PrismaStorage with interactive transaction and disconnect ([3d3abcb](https://github.com/akira-io/node-sisp/commit/3d3abcbceb73a648c88792be6669aa34519d0dce))
- **cli:** Add prisma command to copy the reference schema ([faddfe3](https://github.com/akira-io/node-sisp/commit/faddfe3103fc5d5ff9495333622f78b8cdb1c71b))
- **http:** Add built-in transaction status endpoint to all adapters ([8e5c4cf](https://github.com/akira-io/node-sisp/commit/8e5c4cf6f14c46b0af25cd6b7e940ead3619cbb8))
- **core:** Add payment correlation store and callback verifier ports ([830a1f7](https://github.com/akira-io/node-sisp/commit/830a1f75db7585cf6f5fa5639b1f4e89c44f28b8))
- **events:** Add callback events and make the emitter generic ([5a26224](https://github.com/akira-io/node-sisp/commit/5a262241e89d18328a2701ae90136fb10dc3f848))
- **callback:** Add the storage-free callback pipeline ([a1de7b5](https://github.com/akira-io/node-sisp/commit/a1de7b5c21c64e0eaf81ef363eda395131c02c00))
- **callback:** Add stateless and stateful callback verifiers ([a3c62bc](https://github.com/akira-io/node-sisp/commit/a3c62bc616920dcdfc495e1b19fa7b8a95b27e90))
- **config:** Add the stateless config resolver ([3e7d186](https://github.com/akira-io/node-sisp/commit/3e7d18698ddeabb984057a3b896094cfaecfd775))
- **http:** Add the signed stateless callback result url ([55dafbc](https://github.com/akira-io/node-sisp/commit/55dafbc64c396c00a7735a7f4bfce2ef7842c133))
- **http:** Add the stateless http handlers ([3b681a5](https://github.com/akira-io/node-sisp/commit/3b681a553924591e4b7d423e721558f055a2e879))
- **application:** Add StatelessSisp and its factory ([ddd4258](https://github.com/akira-io/node-sisp/commit/ddd4258dead66122a15a9c3c952f6364dc408e15))
- **BREAKING** **application:** Replace handlePaymentCallback with handleCallback and share the stateless base ([965a867](https://github.com/akira-io/node-sisp/commit/965a867971c90b7e34828a2775a35f7e12fe9888))
- **http:** Add stateless express, fastify and nest adapters ([e37caee](https://github.com/akira-io/node-sisp/commit/e37caee2cb8152ccb8b02c8939b22a62dc05246d))
- **exports:** Export the stateless mode public surface ([ae3dfc2](https://github.com/akira-io/node-sisp/commit/ae3dfc2ac608635b9ba955135597827c6d8fb5e1))


### Other

- **prisma:** Add @akira-io/sisp/prisma subpath and reference schema ([a0c8299](https://github.com/akira-io/node-sisp/commit/a0c829969b4b9b611286cb5c132fea4a0f92bafb))

## [1.0.0-beta.4](https://github.com/akira-io/node-sisp/compare/v1.0.0-beta.3...v1.0.0-beta.4) (2026-06-30)

### Build & CI/CD

- **publish:** Publish prereleases under the beta dist-tag ([98b6fd8](https://github.com/akira-io/node-sisp/commit/98b6fd82fdc454239cdf65ebc9eb105f09596809))

## [1.0.0-beta.3](https://github.com/akira-io/node-sisp/compare/v1.0.0-beta.2...v1.0.0-beta.3) (2026-06-30)

### Bug Fixes

- **payments:** Deduplicate callback replays ([a874fc4](https://github.com/akira-io/node-sisp/commit/a874fc4d094f62962fc607ea6d3415b30aff131f))
- **payments:** Ignore invalid callback fingerprints ([9987ec9](https://github.com/akira-io/node-sisp/commit/9987ec929fd501f5a28129003a7c7d4313ae94e4))
- **payments:** Reject invalid money amounts ([b09c273](https://github.com/akira-io/node-sisp/commit/b09c2737633746dada4500d5c6c07cec07bbb2a9))
- **payments:** Unify money quantization ([d32ecea](https://github.com/akira-io/node-sisp/commit/d32eceaa4d63627ada5a4f8be082c337fff9adf8))
- **http:** Sign callback result links ([f898a54](https://github.com/akira-io/node-sisp/commit/f898a545e3ce0d3acb1affd1c4d4ee5692364428))
- **payments:** Randomize merchant identifiers ([4330903](https://github.com/akira-io/node-sisp/commit/4330903ffa98afb2a9f4c0cac1adb004b0a68d90))
- **payments:** Guard idempotent retry replays ([9dc4757](https://github.com/akira-io/node-sisp/commit/9dc4757f8912cfc3e8d0b8fdbc90e559b42c0ec8))
- **refunds:** Lock transaction before refunding ([37bb093](https://github.com/akira-io/node-sisp/commit/37bb0937781651477ca52d270f252e9310a7b6e6))
- **transactions:** Lock updates before diffing ([aa32ad2](https://github.com/akira-io/node-sisp/commit/aa32ad2d438f9174719964874466bf2d5ea2e4cf))
- **status:** Scope portal credentials per merchant ([508976f](https://github.com/akira-io/node-sisp/commit/508976f25a533f206b339db92dcba10265df57e3))
- **database:** Guard automatic migrations ([b6f49db](https://github.com/akira-io/node-sisp/commit/b6f49dba19a1147c5d34b992723c3493f827160f))
- **driver:** Validate production gateway URL ([353d7be](https://github.com/akira-io/node-sisp/commit/353d7bee54a5ca63475cb43633b503cb5c052f55))
- **security:** Harden payload encryption at rest ([9ab8b21](https://github.com/akira-io/node-sisp/commit/9ab8b210cc6ebcd1f8b6ed3a6b2230086a5f2549))
- **database:** Derive transaction amounts from cents ([790b013](https://github.com/akira-io/node-sisp/commit/790b0133b741d4785fc126f9c737d7342bf91658))
- **security:** Require callback identity fields ([7461608](https://github.com/akira-io/node-sisp/commit/7461608763fb0cd03e2c9e181b437e8c4216bf63))
- **gitignore:** Ignore local secret files ([3d3af33](https://github.com/akira-io/node-sisp/commit/3d3af33bee86247df8ac0aa6b16de1b24eaf3f6b))
- **status:** Surface transport failures ([2364fc1](https://github.com/akira-io/node-sisp/commit/2364fc1d39715fd8f57ef45a21f01fea03c52b2f))
- **database:** Bound transaction history queries ([a882042](https://github.com/akira-io/node-sisp/commit/a882042b2ebf66f722c8ed34485d78f955a32d6d))
- **http:** Harden payment input validation ([3389d0c](https://github.com/akira-io/node-sisp/commit/3389d0c6d0d8b7786be18b011b06d9d1d89c8b1b))
- **database:** Import knex via default export so ESM bundle loads ([4865563](https://github.com/akira-io/node-sisp/commit/4865563f1970c9449d3f54f4921df0c99284d992))
- **payments:** Cap merchantRef/merchantSession at SISP 15-char limit ([a4207b3](https://github.com/akira-io/node-sisp/commit/a4207b337f3c4c1eee10380d2654692623f01184))
- **payments:** Use unbiased randomInt for identifier entropy ([80d4ecf](https://github.com/akira-io/node-sisp/commit/80d4ecfffe94bc95cbb41a9df03e1afe74d30d42))
- **payments:** Fail transaction and emit payment:failed on invalid callback fingerprint ([9a617f7](https://github.com/akira-io/node-sisp/commit/9a617f7639e4668f5ba1ebb1e1c4309f4a041493))


### Code Refactoring

- **architecture:** Restructure into hexagonal layers ([790b94d](https://github.com/akira-io/node-sisp/commit/790b94d3668952019574c31879e584ed075b2619))


### Features

- **http:** Support frontendResultUrl to hand callbacks back to a SPA ([1c20ad3](https://github.com/akira-io/node-sisp/commit/1c20ad3a8f90d8367de4ce7208ed995e48cc8141))
- **database:** Add Transaction.list() for paginated transaction listing ([fb904e4](https://github.com/akira-io/node-sisp/commit/fb904e4a1a38163ee205b8f6794e2d8146a4f4cb))
- **payments:** Cancel transaction and emit event on UserCancelled callback ([44f1621](https://github.com/akira-io/node-sisp/commit/44f1621af6d7823ea156f1d4edee8d762caa21a9))
- **http:** Add JSON payment-intent endpoint for SPAs ([ff880e1](https://github.com/akira-io/node-sisp/commit/ff880e1f258394e2e06f37e17b7ec52cc1e4664a))

## [1.0.0-beta.2](https://github.com/akira-io/node-sisp/compare/v1.0.0-beta.1...v1.0.0-beta.2) (2026-06-20)

### Bug Fixes

- **payments:** Add SISP payment intents ([070e5d3](https://github.com/akira-io/node-sisp/commit/070e5d396583dba5db8b01a186076941ec6fbda3))
- **payments:** Harden idempotent retry attempts ([2b97910](https://github.com/akira-io/node-sisp/commit/2b9791012e19adefeb60a583b8b9b72669d4f6cc))
- **payments:** Handle retry attempt races ([64a196e](https://github.com/akira-io/node-sisp/commit/64a196e263a23893c4efb0d72448d79bb62f1872))
- **config:** Normalize boolean flags ([389ec64](https://github.com/akira-io/node-sisp/commit/389ec64955f502d4fc5e737a580f6eeb4dfc0af5))

## [1.0.0-beta.1](https://github.com/akira-io/node-sisp/compare/...v1.0.0-beta.1) (2026-06-14)

### Bug Fixes

- **tooling:** Exclude SVG assets from biome, enable parameter decorators, apply pending formatting ([ee06c2e](https://github.com/akira-io/node-sisp/commit/ee06c2e620ca26c5f299cd7a420d6756501ddece))
- **http:** Rate limit the refund route and replace the email regex with a linear validator ([b25f2e2](https://github.com/akira-io/node-sisp/commit/b25f2e27f1deb34fbcbcb91c93a715b2f94e846d))
- **sandbox:** Use unbiased randomInt for fake gateway token generation ([dc37b82](https://github.com/akira-io/node-sisp/commit/dc37b82aa8efd3a4521ad55e49e787b3054ae54c))


### Code Refactoring

- **db:** Rename repositories directory to models mirroring the Laravel package layout ([9c22a1e](https://github.com/akira-io/node-sisp/commit/9c22a1e1a7a5542812b1af161159180d3851530f))
- **db:** Drop the Repository suffix from model classes and expose them as sisp.models ([778706c](https://github.com/akira-io/node-sisp/commit/778706c428de8af58c12e4e4417e62af1ccc6741))


### Features

- **support:** Port SispAmount thousandths parsing and reference generators ([f7dfd17](https://github.com/akira-io/node-sisp/commit/f7dfd177386a630532870f3efdb8d4501fbed5a1))
- **config:** Mirror config/sisp.php keys with defaults and credentials resolver ([3fb9511](https://github.com/akira-io/node-sisp/commit/3fb951106128f3d0bd6485621fa06dac407abbaa))
- **fingerprints:** Port token, payment, callback, and refund fingerprints with PHP golden vectors ([ddf53a9](https://github.com/akira-io/node-sisp/commit/ddf53a9a47d9ec094383ea9f0a268d88ff3e38e7))
- **enums:** Port statuses, transaction codes, and message types with generated translations ([34ed216](https://github.com/akira-io/node-sisp/commit/34ed216355f56798a3f50f0ffb46a2e3a667fd28))
- **db:** Add knex bootstrap with bundled migrations and idempotent auto-migrate ([b87293c](https://github.com/akira-io/node-sisp/commit/b87293cce85d9b01bc22a8053a5d6946a952f125))
- **db:** Add repositories with AES-256-GCM payload encryption and transaction change logs ([58532c5](https://github.com/akira-io/node-sisp/commit/58532c51e6a29ece4af6d6a20ccd2fdd10f318e6))
- **events:** Add typed emitter with isolated listener failures ([17d1ab3](https://github.com/akira-io/node-sisp/commit/17d1ab3d2e644c4128df6b567efe21ef3e1e240e))
- **drivers:** Add SispManager with production and sandbox drivers plus extend hook ([63897ed](https://github.com/akira-io/node-sisp/commit/63897ed4cb6c6ab97f8604ba3ec6750a003a77a6))
- **pipelines:** Add PaymentBuilder, request payload action, and payment pipeline with guards ([80d013e](https://github.com/akira-io/node-sisp/commit/80d013ec3491887ce0d123ea3fc5be3cee495ad1))
- **pipelines:** Add callback pipeline with fingerprint validation and reconciliation ([c9a077b](https://github.com/akira-io/node-sisp/commit/c9a077bf521ff124cd8da3bcfeb880d5c50e3031))
- **sandbox:** Add fake gateway payload builder with signed callbacks ([450e2dc](https://github.com/akira-io/node-sisp/commit/450e2dc57f393d3d56e64afb9bd45df3afd73a99))
- **http:** Add core handlers with payment validation, callback flow, and country catalog ([5158190](https://github.com/akira-io/node-sisp/commit/51581903ef98fcc354632bbb1088dd772082ef85))
- **core:** Add createSisp facade and Express adapter with sandbox E2E coverage ([705e47a](https://github.com/akira-io/node-sisp/commit/705e47ae82325888d7fee4e7b925f859750faceb))
- **support:** Add HMAC signed expiring URLs keyed from appKey ([aa24aca](https://github.com/akira-io/node-sisp/commit/aa24acafe00dfe536dc5436fd961a3f0e21cc1e3))
- **actions:** Add cancel flow with signed route and transaction:cancelled event ([a5b5594](https://github.com/akira-io/node-sisp/commit/a5b559450500541d8eee60881f86a1d7bd5816fa))
- **actions:** Add retry flow with signed expiring URLs and session rotation ([f4af720](https://github.com/akira-io/node-sisp/commit/f4af720fe124cb374ff2eb02abb3c7a070031021))
- **builders:** Add RefundBuilder with signed reversal requests and local balance tracking ([6789488](https://github.com/akira-io/node-sisp/commit/6789488165835601246c7f5514d6bfc8d2594050))
- **drivers:** Add transaction-status client with reconciliation and reconcilePending ([6004e9b](https://github.com/akira-io/node-sisp/commit/6004e9b86904c7ea6914f9fe543563cb8d6ab051))
- **core:** Add forCredentials multi-merchant scoping through ScopedSisp ([698ae56](https://github.com/akira-io/node-sisp/commit/698ae563e657e25abd7fa5598f6dea890cf8d241))
- **cli:** Add sisp binary with migrate and reconcile-pending commands ([f1a532c](https://github.com/akira-io/node-sisp/commit/f1a532c788f2bef63b18b8252be264da80534728))
- **fastify:** Add Fastify adapter reusing the core handlers ([a68172b](https://github.com/akira-io/node-sisp/commit/a68172b264b3ce61aea4822e0eb0db10da1dff9a))
- **nest:** Add SispModule dynamic module with controller over the core handlers ([000ef12](https://github.com/akira-io/node-sisp/commit/000ef12f24e4be8002ad716f099041978b83b839))

