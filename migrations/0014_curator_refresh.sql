-- Retire only the original 36 museum selections. Preserve their IDs and
-- history, the four founding finds, and every community nomination.
UPDATE finds SET status='removed', reason='Retired from the opening collection.'
WHERE collector='museum' AND status='published' AND platform IN ('Reddit','Twitter')
  AND id IN (
    'collection-rd-01',
    'collection-rd-02',
    'collection-rd-03',
    'collection-rd-04',
    'collection-rd-05',
    'collection-rd-06',
    'collection-rd-07',
    'collection-rd-08',
    'collection-rd-09',
    'collection-rd-10',
    'collection-rd-11',
    'collection-rd-12',
    'collection-rd-13',
    'collection-rd-14',
    'collection-rd-15',
    'collection-rd-16',
    'collection-rd-17',
    'collection-rd-18',
    'collection-tw-01',
    'collection-tw-02',
    'collection-tw-03',
    'collection-tw-04',
    'collection-tw-05',
    'collection-tw-06',
    'collection-tw-07',
    'collection-tw-08',
    'collection-tw-09',
    'collection-tw-10',
    'collection-tw-11',
    'collection-tw-12',
    'collection-tw-13',
    'collection-tw-14',
    'collection-tw-15',
    'collection-tw-16',
    'collection-tw-17',
    'collection-tw-18'
  );

-- New identities keep votes and reports attached to their original sources.
-- The two dinner accounts sort together outside the rotating daily picks.
INSERT INTO finds(id,source,url,platform,creator,title,note,collector,published,evidence,status,featured) VALUES
('collection-rd-new-01-crow-army','r:ki6fnd','https://www.reddit.com/r/legaladvice/comments/ki6fnd/oregon_i_accidentally_created_an_army_of_crow/','Reddit','u/cranne','[oregon] I accidentally created an army of crow body guards. Am I liable if my murder attempts murder?','','museum','2020-12-22','Reddit oEmbed ki6fnd and r/legaladvice post date','published',1),
('collection-rd-new-02-chicken','r:aqk9la','https://www.reddit.com/r/NoStupidQuestions/comments/aqk9la/if_kinetic_energy_is_converted_into_thermal/','Reddit','u/MrWaterplant','If kinetic energy is converted into thermal energy, how hard to I have to slap a chicken to cook it?','','museum','2019-02-14','Reddit oEmbed aqk9la and https://knowyourmeme.com/memes/slaps-chicken-at-327595-mph','published',1),
('collection-rd-new-03-steak','r:3im341','https://www.reddit.com/r/tifu/comments/3im341/tifu_by_throwing_my_steak_out_a_window/','Reddit','u/defenestrate_me_now','TIFU by throwing my steak out a window','','museum','2015-08-27T16:10:08.000Z','Reddit oEmbed 3im341 and created_utc in https://huggingface.co/datasets/HuggingFaceGECLM/REDDIT_submissions (tifu)','published',0),
('collection-rd-new-04-steak-reply','r:7jbzcf','https://www.reddit.com/r/tifu/comments/7jbzcf/tifu_by_allowing_my_husband_to_come_to_dinner_at/','Reddit','u/mrs_defenestrator','TIFU by allowing my husband to come to dinner at my boss'' house','','museum','2017-12-12T16:50:11.000Z','Reddit oEmbed 7jbzcf and created_utc in https://huggingface.co/datasets/HuggingFaceGECLM/REDDIT_submissions (tifu)','published',0),
('collection-rd-new-05-yogurt','r:bjd41e','https://www.reddit.com/r/AmItheAsshole/comments/bjd41e/aita_for_throwing_away_my_boyfriends_potentially/','Reddit','u/duck_fairy','AITA for Throwing Away my Boyfriend''s Potentially Illegal Yogurt Collection?','','museum','2019-05-01','Reddit oEmbed bjd41e and r/AmItheAsshole post date','published',1),
('collection-rd-new-06-french','r:bmazsz','https://www.reddit.com/r/tifu/comments/bmazsz/tifu_by_taking_lsd_and_pretending_to_be_french/','Reddit','u/f7tj78','TIFU by taking LSD and pretending to be French for 10 months','','museum','2019-05-08T21:20:53.000Z','Reddit oEmbed bmazsz and created_utc in https://huggingface.co/datasets/HuggingFaceGECLM/REDDIT_submissions (tifu)','published',0),
('collection-rd-new-07-jorts','r:rfwgmc','https://www.reddit.com/r/AmItheAsshole/comments/rfwgmc/aita_for_perpetuating_ethnic_stereotypes_about/','Reddit','u/throwawayorangecat','AITA for “perpetuating ethnic stereotypes” about Jorts?

“This post is about 2 cats who are named Jean and Jorts…”','','museum','2021-12-13','Reddit oEmbed rfwgmc and https://knowyourmeme.com/memes/jorts-the-cat','published',0),
('collection-rd-new-08-party-sub','r:ca7bdz','https://www.reddit.com/r/AmItheAsshole/comments/ca7bdz/aita_because_i_ate_more_than_my_share_of_a_6_foot/','Reddit','u/bigjellybelli','AITA because I ate more than "my share" of a 6 foot party sub last night?','','museum','2019-07-07','Reddit oEmbed ca7bdz and r/AmItheAsshole post date','published',0),
('collection-rd-new-09-jubilee','r:v1tilh','https://www.reddit.com/r/AskUK/comments/v1tilh/banned_from_my_street_on_friday_is_this_allowed/','Reddit','u/MarvelLifeForever','Banned from my street on Friday. Is this allowed?

“…they aksed for £14 per household so they could buy 17kg of Chicken for the party.”','','museum','2022-05-31','Reddit oEmbed v1tilh and r/AskUK post date','published',0),
('collection-rd-new-10-pocket','rc:c7qyp13','https://www.reddit.com/r/AskReddit/comments/15yaap/comment/c7qyp13/','Reddit','[account deleted]','I possess a device, in my pocket …

I use it to look at pictures of cats and get in arguments with strangers.','','museum','2013-01-04T16:57:38.000Z','Reddit oEmbed c7qyp13 and created_utc in https://huggingface.co/datasets/fddemarco/pushshift-reddit-comments (RC_2013-01)','published',0),
('collection-tw-new-01-ducks','x:992289990083166210','https://x.com/weinerdog4life/status/992289990083166210','Twitter','@weinerdog4life','The elites don’t want you to know this but the ducks at the park are free you can take them home I have 458 ducks','','museum','2018-05-04T06:29:04.149Z','X oEmbed and tweet ID 992289990083166210','published',1),
('collection-tw-new-02-tony-hawk','x:844308362070151168','https://x.com/tonyhawk/status/844308362070151168','Twitter','@tonyhawk','TSA agent (checking my ID): "Hawk, like that skateboarder Tony Hawk!"
Me: exactly
Her: "Cool, I wonder what he''s up to these days"
Me: this','','museum','2017-03-21T22:02:54.665Z','X oEmbed and tweet ID 844308362070151168','published',1),
('collection-tw-new-03-black-friday','x:933938231472771072','https://x.com/McDonaldsCorp/status/933938231472771072','Twitter','@McDonaldsCorp','Black Friday **** Need copy and link****','','museum','2017-11-24T06:00:00.773Z','X oEmbed and tweet ID 933938231472771072','published',1),
('collection-tw-new-04-skeleton-war','x:361282749086175234','https://x.com/dril/status/361282749086175234','Twitter','@dril','if your grave doesnt say "rest in peace" on it you are automatically drafted into the skeleton war','','museum','2013-07-28T00:31:34.348Z','X oEmbed and tweet ID 361282749086175234','published',0),
('collection-tw-new-05-kfc','x:921103567771131904','https://x.com/edgette22/status/921103567771131904','Twitter','@edgette22','.@KFC follows 11 people.

Those 11 people? 5 Spice Girls and 6 guys named Herb.

11 Herbs & Spices. I need time to process this.','','museum','2017-10-19T19:59:38.490Z','X oEmbed and tweet ID 921103567771131904','published',0),
('collection-tw-new-06-twilight','x:1067110126123794432','https://x.com/AnnaKendrick47/status/1067110126123794432','Twitter','@AnnaKendrick47','Holy shit. I just remembered I was in Twilight.','','museum','2018-11-26T17:37:34.672Z','X oEmbed and tweet ID 1067110126123794432','published',0),
('collection-tw-new-07-main-character','x:1080665226410889217','https://x.com/maplecocaine/status/1080665226410889217','Twitter','@maplecocaine','Each day on twitter there is one main character. The goal is to never be it','','museum','2019-01-03T03:20:42.422Z','X oEmbed and tweet ID 1080665226410889217','published',0),
('collection-tw-new-08-mirrors','x:329768040235413504','https://x.com/jaden/status/329768040235413504','Twitter','@jaden','How Can Mirrors Be Real If Our Eyes Aren''t Real','','museum','2013-05-02T01:23:22.243Z','X oEmbed and tweet ID 329768040235413504','published',0),
('collection-tw-new-09-corn-cob','x:134787490526658561','https://x.com/dril/status/134787490526658561','Twitter','@dril','"im not owned!  im not owned!!", i continue to insist as i slowly shrink and transform into a corn cob','','museum','2011-11-11T00:20:16.629Z','X oEmbed and tweet ID 134787490526658561','published',0),
('collection-tw-new-10-moonpie','x:1082422165696335873','https://x.com/MoonPie/status/1082422165696335873','Twitter','@MoonPie','The reason that brands talk to each other on this website is that we have no other friends in real life','','museum','2019-01-07T23:42:09.390Z','X oEmbed and tweet ID 1082422165696335873','published',0);
