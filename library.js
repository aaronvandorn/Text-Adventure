if (typeof module !== 'undefined') Object.assign(globalThis, require('./zcompile.js'));
/* The game library: the parser, standard actions and choice scenes built into every exported game,
   and buildStory(), which combines them with an author's project. Written for this project, not taken from Zork. */
const ATTRS = ['VISITED', 'DARK', 'X1', 'DOOR', 'CONT', 'OPEN', 'OPENABLE', 'LOCKED', 'SURF', 'TRANS', 'SCEN', 'PERSON', 'WEAR', 'WORN', 'EDIBLE', 'SWITCH', 'ON', 'FIXED', 'TOUCH', 'PROPER', 'PLURAL', 'AN', 'LAMP', 'DRINK'];
const P = { WORDS: 1, DESC: 2, FIRST: 3, READ: 4, KEY: 5, POINTS: 6, SCENE: 7 };
// name: [number, nouns wanted (0 none, 1 one, 2 two, 3 optional), words]
const VERBS = {
  look: [1, 3, 'look l'], examine: [2, 1, 'examine x inspect describe check study'], inventory: [3, 0, 'inventory i inv'], take: [4, 1, 'take get grab pick carry hold'], drop: [5, 1, 'drop discard'],
  open: [6, 1, 'open'], close: [7, 1, 'close shut'], unlock: [8, 1, 'unlock'], lock: [9, 1, 'lock'], go: [10, 3, 'go walk run head'], read: [11, 1, 'read'],
  'turn on': [12, 1, 'light ignite activate'], 'turn off': [13, 1, 'extinguish douse snuff deactivate'], wear: [14, 1, 'wear don'], 'take off': [15, 1, 'remove doff'],
  'put in': [16, 2, 'put place insert'], 'put on': [17, 2, ''], give: [18, 2, 'give offer hand feed'], show: [19, 2, 'show'], 'talk to': [20, 1, 'talk speak ask tell greet'],
  attack: [21, 1, 'attack kill hit fight punch kick stab'], eat: [22, 1, 'eat taste'], drink: [23, 1, 'drink sip'], push: [24, 1, 'push press move shove'], pull: [25, 1, 'pull drag tug'], turn: [26, 1, 'turn rotate twist spin'],
  touch: [27, 1, 'touch feel rub pat'], smell: [28, 3, 'smell sniff'], listen: [29, 3, 'listen hear'], wait: [30, 0, 'wait z'], enter: [31, 3, 'enter'], search: [32, 1, 'search'], jump: [33, 3, 'jump leap'],
  climb: [34, 3, 'climb scale'], sleep: [35, 0, 'sleep nap'], sing: [36, 0, 'sing'], throw: [37, 1, 'throw toss hurl'], wave: [38, 3, 'wave'], leave: [39, 3, 'leave exit'],
  score: [40, 0, 'score'], save: [41, 0, 'save'], restore: [42, 0, 'restore load'], restart: [43, 0, 'restart'], quit: [44, 0, 'quit q'], again: [45, 0, 'again g'], help: [46, 0, 'help about info'],
  break: [47, 1, 'break smash destroy'], burn: [48, 1, 'burn'], cut: [49, 1, 'cut slice chop'], tie: [50, 1, 'tie fasten attach'], untie: [51, 1, 'untie detach'], dig: [52, 3, 'dig'], knock: [53, 3, 'knock'], kiss: [54, 1, 'kiss hug'], wake: [55, 1, 'wake rouse'], swim: [56, 3, 'swim'], pray: [57, 0, 'pray'], yes: [58, 0, 'yes y'], no: [59, 0, 'no'], use: [60, 1, 'use'],
};
const META = new Set(['score', 'save', 'restore', 'restart', 'quit', 'again', 'help']);
const DIRWORDS = { 31: 'north n', 30: 'east e', 29: 'west w', 28: 'south s', 27: 'northeast ne', 26: 'northwest nw', 25: 'southeast se', 24: 'southwest sw', 23: 'up u', 22: 'down d', 21: 'in inside', 20: 'out outside' };
const PREPS = 'in inside into on onto off up down out under behind through at to with from about over against using';
const NOISE = 'the a an of some my this that then please';

const LIBRARY = String.raw`
(global over) (global overmsg) (global litnow 1) (global wi) (global nw) (global cs) (global ce) (global ci) (global vb) (global p1) (global p2)
(global cnt1) (global cnt2) (global multi) (global nobj) (global n1) (global n2) (global pend) (global aslot) (global itobj) (global vword)
(global lv) (global la) (global lb) (global sure) (global stepped)
(array ibuf 102 100) (array pbuf 124 30) (array w1 20) (array w2 20) (array objs 16) (array ctab 40)

(fn the (o) () (when (not (has o PROPER)) (print "the ")) (name o))
(fn cthe (o) () (when (not (has o PROPER)) (print "The ")) (name o))
(fn an (o) () (when (not (has o PROPER)) (if (has o PLURAL) (print "some ") (if (has o AN) (print "an ") (print "a ")))) (name o))
(fn is (o) () (if (has o PLURAL) (print " are ") (print " is ")))
(fn glow (o) () (when (not (has o LAMP)) (return 0)) (when (not (has o SWITCH)) (return 1)) (return (has o ON)))

; what can be reached, ignoring light
(fn doorhere (o) (d a) (set d 31)
  (while (> d 19) (set a (propaddr here d)) (when a (when (= (proplen a) 5) (when (= (loadb a 1) o) (return d)))) (set d (- d 1)))
  (return 0))
(fn reach (o) (p) (when (= o 1) (return 1)) (when (has o DOOR) (return (doorhere o)))
  (set p (parent o))
  (while p
    (when (= p 1 here) (return 1))
    (when (and (has p CONT) (not (has p OPEN)) (not (has p TRANS))) (return 0))
    (set p (parent p)))
  (return 0))
(fn held (o) () (while o (when (= o 1) (return 1)) (set o (parent o))) (return 0))
(fn inscope (o) () (when (not (reach o)) (return 0)) (when litnow (return 1)) (return (held o)))
(fn islit () (o) (when (not (has here DARK)) (return 1)) (set o FIRST)
  (while (not (> o LAST)) (when (glow o) (when (reach o) (return 1))) (set o (+ o 1)))
  (return 0))

; describing places
(fn listable (o) () (when (or (= o 1) (has o SCEN) (has o DOOR)) (return 0))
  (when (and (prop o FIRSTP) (not (has o TOUCH)) (in o here)) (return 0)) (return 1))
(fn kids (p) (o n) (set o (child p)) (while o (when (listable o) (set n (+ n 1))) (set o (sibling o))) (return n))
(fn listing (p) (o n) (set n (kids p)) (set o (child p))
  (while o
    (when (listable o) (an o)
      (when (has o WORN) (print " (being worn)"))
      (when (and (has o SWITCH) (glow o)) (print " (providing light)"))
      (set n (- n 1)) (if (= n 1) (print " and ") (when n (print ", "))))
    (set o (sibling o))))
(fn contents (p) (o) (set o (child p))
  (while o
    (when (and (!= o 1) (or (has o SURF) (and (has o CONT) (or (has o OPEN) (has o TRANS))))) (when (kids o) (if (has o SURF) (print "On ") (print "In ")) (the o) (print " you see ") (listing o) (print "." nl)) (contents o))
    (set o (sibling o))))
(fn look () (o)
  (when (not litnow) (print "Darkness" nl "It's too dark to see anything." nl) (return 1))
  (name here) (print nl)
  (when (prop here DESC) (prints (prop here DESC)) (print nl))
  (set o (child here))
  (while o (when (and (prop o FIRSTP) (not (has o TOUCH)) (not (has o SCEN))) (prints (prop o FIRSTP)) (print nl)) (set o (sibling o)))
  (when (kids here) (print "You can see ") (listing here) (print " here." nl))
  (contents here))
(fn addscore (n) () (when n (set score (+ score n)) (print "[Your score has gone ") (if (< n 0) (print "down by " (num (- 0 n))) (print "up by " (num n))) (print ".]" nl)))
(fn moveto (r) () (move 1 r) (set here r) (set stepped 1) (set litnow (islit)) (look)
  (when (not (has r VISITED)) (give r VISITED) (addscore (prop r POINTS)))
  (onenter))
(fn going (d) (a n f)
  (when (not d) (print "Which way? Try a direction such as NORTH or UP." nl) (return 0))
  (set a (propaddr here d))
  (when (not a) (print "You can't go that way." nl) (return 0))
  (set n (proplen a))
  (when (= n 2) (prints (loadw a 0)) (print nl) (return 0))
  (when (= n 4) (when (not (loadb flags (loadb a 1))) (if (loadw a 1) (prints (loadw a 1)) (print "You can't go that way.")) (print nl) (return 0)))
  (when (= n 5) (set f (loadb a 1))
    (when (not (has f OPEN)) (when (has f LOCKED) (cthe f) (is f) (print "locked." nl) (return 0)) (give f OPEN) (print "(opening " (the f) " first)" nl)))
  (moveto (loadb a 0)) (return 1))

; actions
(fn dotake (o) (p)
  (when (= o 1) (print "You're already carrying yourself." nl) (return 0))
  (when (in o 1) (print "You already have that." nl) (return 0))
  (when (has o PERSON) (cthe o) (print " might object to that." nl) (return 0))
  (when (or (has o SCEN) (has o FIXED) (has o DOOR)) (print "You can't take that." nl) (return 0))
  (set p (parent o)) (while (and p (!= p 1 here)) (when (and (has p CONT) (not (has p OPEN))) (cthe p) (is p) (print "closed." nl) (return 0)) (set p (parent p)))
  (when (has (parent o) PERSON) (cthe (parent o)) (print " won't let go of it." nl) (return 0))
  (move o 1) (when (not (has o TOUCH)) (give o TOUCH) (when (prop o POINTS) (print "Taken." nl) (addscore (prop o POINTS)) (return 2)))
  (return 1))
(fn hold (o) () (when (in o 1) (return 1)) (when (or (= o 1) (has o SCEN) (has o FIXED) (has o PERSON) (has o DOOR)) (print "You'd have to be holding that first." nl) (return 0))
  (print "(first taking " (the o) ")" nl) (return (dotake o)))
(fn done () () (print "Done." nl) (return 1))
(fn cant () () (print "You can't do that to " (the la) "." nl) (return 0))
(fn nothing () () (print "Nothing happens." nl) (return 0))
(fn state (a) () (when (or (has a OPENABLE) (has a DOOR)) (cthe a) (is a) (if (has a OPEN) (print "open." nl) (print "closed." nl)))
  (when (has a SWITCH) (cthe a) (is a) (if (has a ON) (print "on." nl) (print "off." nl)))
  (when (or (has a SURF) (and (has a CONT) (or (has a OPEN) (has a TRANS)))) (when (kids a) (if (has a SURF) (print "On ") (print "In ")) (the a) (print " you see ") (listing a) (print "." nl))))
(fn examine (a) ()
  (when (= a 1) (print "As good-looking as ever." nl) (return 1))
  (if (prop a DESC) (do (prints (prop a DESC)) (print nl)) (when (not (or (has a OPENABLE) (has a DOOR) (has a SWITCH) (has a SURF))) (print "You see nothing special about " (the a) "." nl)))
  (state a) (when (and (has a PERSON) (kids a)) (cthe a) (print " has ") (listing a) (print "." nl)) (return 1))
(fn doopen (a) ()
  (when (not (has a OPENABLE)) (return (cant)))
  (when (has a OPEN) (print "That's already open." nl) (return 0))
  (when (has a LOCKED) (cthe a) (print " seems to be locked." nl) (return 0))
  (give a OPEN) (set litnow (islit))
  (if (and (has a CONT) (kids a)) (do (print "You open " (the a) ", revealing ") (listing a) (print "." nl)) (print "You open " (the a) "." nl)) (return 1))
(fn dounlock (a b lk) (k)
  (set k (prop a KEYP))
  (when (not k) (print "That doesn't seem to have a lock." nl) (return 0))
  (when (and lk (has a LOCKED)) (print "It's already locked." nl) (return 0))
  (when (and (not lk) (not (has a LOCKED))) (print "It's already unlocked." nl) (return 0))
  (when (not b) (when (not (in k 1)) (print "You don't have anything that fits the lock." nl) (return 0)) (set b k) (print "(with " (the k) ")" nl))
  (when (not (in b 1)) (print "You aren't holding " (the b) "." nl) (return 0))
  (when (!= b k) (cthe b) (print " doesn't fit the lock." nl) (return 0))
  (if lk (do (ungive a OPEN) (give a LOCKED) (print "You lock " (the a) "." nl)) (do (ungive a LOCKED) (print "You unlock " (the a) "." nl))) (return 1))
(fn doput (a b on) (p)
  (when (not (hold a)) (return 0))
  (when (= a b) (print "That would take some doing." nl) (return 0))
  (set p b) (while p (when (= p a) (print "That would take some doing." nl) (return 0)) (set p (parent p)))
  (if (or (has b SURF) (and (not on) (has b CONT)))
    (when (and (has b CONT) (not (has b SURF)) (not (has b OPEN))) (cthe b) (is b) (print "closed." nl) (return 0))
    (do (print "You can't put things there." nl) (return 0)))
  (ungive a WORN) (move a b) (set litnow (islit)) (return (done)))
(fn talk (a) () (when (not (has a PERSON)) (print "You get no reply." nl) (return 0))
  (when (prop a SCENEP) (playscene (prop a SCENEP)) (return 1)) (cthe a) (print " has nothing to say right now." nl) (return 0))
(fn standard (v a b) (d)
  (when (= v 1) (look) (return 1))
  (when (= v 2 32) (when (and (= v 32) (has a CONT) (not (has a OPEN)) (not (has a TRANS))) (cthe a) (is a) (print "closed." nl) (return 0))
    (when (and (= v 32) (or (has a CONT) (has a SURF)) (not (kids a))) (print "You find nothing there." nl) (return 1)) (return (examine a)))
  (when (= v 3) (if (kids 1) (do (print "You are carrying ") (listing 1) (print "." nl) (contents 1)) (print "You are empty-handed." nl)) (return 1))
  (when (= v 4) (set d (dotake a)) (when (= d 1) (print "Taken." nl)) (return d))
  (when (= v 5) (when (not (in a 1)) (print "You aren't holding that." nl) (return 0)) (ungive a WORN) (move a here) (give a TOUCH) (print "Dropped." nl) (return 1))
  (when (= v 6) (return (doopen a)))
  (when (= v 7) (when (not (has a OPENABLE)) (return (cant))) (when (not (has a OPEN)) (print "That's already closed." nl) (return 0)) (ungive a OPEN) (print "You close " (the a) "." nl) (return 1))
  (when (= v 8) (return (dounlock a b 0)))
  (when (= v 9) (return (dounlock a b 1)))
  (when (= v 10) (return (going a)))
  (when (= v 11) (when (not litnow) (print "It's too dark to read." nl) (return 0)) (when (prop a READP) (prints (prop a READP)) (print nl) (return 1)) (print "There's nothing written there." nl) (return 0))
  (when (= v 12) (when (not (has a SWITCH)) (return (cant))) (when (has a ON) (print "It's already on." nl) (return 0)) (give a ON) (cthe a) (is a) (print "now on." nl)
    (when (and (not litnow) (islit)) (set litnow 1) (print nl) (look)) (return 1))
  (when (= v 13) (when (not (has a SWITCH)) (return (cant))) (when (not (has a ON)) (print "It's already off." nl) (return 0)) (ungive a ON) (cthe a) (is a) (print "now off." nl) (return 1))
  (when (= v 14) (when (not (has a WEAR)) (print "You can't wear that." nl) (return 0)) (when (has a WORN) (print "You're already wearing that." nl) (return 0)) (when (not (hold a)) (return 0)) (give a WORN) (print "You put on " (the a) "." nl) (return 1))
  (when (= v 15) (when (not (has a WORN)) (when (not (in a 1)) (return (standard 4 a 0))) (print "You aren't wearing that." nl) (return 0)) (ungive a WORN) (print "You take off " (the a) "." nl) (return 1))
  (when (= v 16 17) (return (doput a b (= v 17))))
  (when (= v 18) (when (not (hold a)) (return 0)) (when (not (has b PERSON)) (print "You can only give things to someone." nl) (return 0)) (cthe b) (print " politely declines." nl) (return 0))
  (when (= v 19) (when (not (hold a)) (return 0)) (cthe b) (print " doesn't react." nl) (return 0))
  (when (= v 20) (return (talk a)))
  (return (standard2 v a b)))
(fn standard2 (v a b) (d)
  (when (= v 21) (print "That wouldn't solve anything." nl) (return 0))
  (when (= v 22) (when (not (has a EDIBLE)) (print "That's plainly inedible." nl) (return 0)) (when (not (hold a)) (return 0)) (remove a) (print "You eat " (the a) ". Not bad." nl) (return 1))
  (when (= v 23) (when (not (has a DRINK)) (print "You can't drink that." nl) (return 0)) (when (not (has a SCEN)) (remove a)) (print "You drink " (the a) ". Refreshing." nl) (return 1))
  (when (= v 27) (print "You feel nothing unusual." nl) (return 1))
  (when (= v 28) (print "You smell nothing unusual." nl) (return 1))
  (when (= v 29) (print "You hear nothing unusual." nl) (return 1))
  (when (= v 30) (print "Time passes." nl) (return 1))
  (when (= v 31 34)
    (when (not a) (if (= v 31) (return (going 21)) (return (going 23))))
    (when (has a DOOR) (set d (doorhere a)) (when d (return (going d)))) (if (= v 31) (print "You can't get into that." nl) (print "There's no use climbing that." nl)) (return 0))
  (when (= v 39) (return (going 20)))
  (when (= v 33) (print "You jump on the spot. Exhilarating." nl) (return 1))
  (when (= v 35) (print "You aren't tired." nl) (return 0))
  (when (= v 36) (print "Your singing leaves room for improvement." nl) (return 1))
  (when (= v 37) (when (not (in a 1)) (print "You aren't holding that." nl) (return 0)) (ungive a WORN) (move a here) (give a TOUCH) (print "Thrown." nl) (return 1))
  (when (= v 38) (print "You wave. Nobody waves back." nl) (return 1))
  (when (= v 58 59) (print "That was a rhetorical question." nl) (return 0))
  (when (= v 60) (print "You'll need to be more specific about how to use it." nl) (return 0))
  (return (nothing)))
(fn meta (v) ()
  (when (= v 40) (print "Your score is " (num score)) (when MAXSCORE (print " of a possible " (num MAXSCORE))) (print ", in " (num turns)) (if (= turns 1) (print " turn." nl) (print " turns." nl)))
  (when (= v 41) (if (save) (print "Saved." nl) (print "Save failed." nl)))
  (when (= v 42) (if (restore) (print "Restored." nl) (print "Restore failed." nl)))
  (when (= v 43) (when (confirm) (restart)))
  (when (= v 44) (when (confirm) (quit)))
  (when (= v 46) (print "Type short commands such as LOOK, EXAMINE LAMP, TAKE KEY, OPEN DOOR, PUT COIN IN JAR, TALK TO GUARD or UNLOCK DOOR WITH KEY. Move with compass directions: N, SOUTHEAST, UP, IN. INVENTORY lists what you carry." nl)))
(fn confirm () () (print "Are you sure? >") (getline) (return (= (w 1) 'yes 'y)))

; the parser
(fn getline () () (read ibuf pbuf) (set nw (loadb pbuf 1)) (set wi 1))
(fn w (i) () (when (> i nw) (return 0)) (return (loadw pbuf (- (* i 2) 1))))
(fn flag (x f) () (when (not x) (return 0)) (return (bitand (loadb x 4) f)))
(fn printword (i) (n p) (set n (loadb pbuf (* i 4))) (set p (loadb pbuf (+ (* i 4) 1))) (while n (char (loadb ibuf p)) (set p (+ p 1)) (set n (- n 1))))
(fn wt (slot) () (when (= slot 1) (return w1)) (return w2))
(fn cnt (slot) () (when (= slot 1) (return cnt1)) (return cnt2))
(fn noise () () (while (and (< ci ce) (flag (w ci) 4)) (set ci (+ ci 1))))
(fn clause () (i)
  (while (and (not (> wi nw)) (= (w wi) '. 'then ', 'and)) (set wi (+ wi 1)))
  (when (> wi nw) (return 0))
  (set i wi) (while (and (not (> i nw)) (not (= (w i) '. 'then))) (when (not (w i)) (print "I don't know the word \"" (printword i) "\"." nl) (set wi 99) (set pend 0) (return 0)) (set i (+ i 1)))
  (set cs wi) (set ce i) (set wi i) (when (not (parse)) (set wi 99)) (return 1))
(fn phrase (slot n) (x)
  (while (and (< ci ce) (not (flag (w ci) 8)) (not (= (w ci) 'and ',)))
    (set x (w ci)) (when (and (not (flag x 4)) (< n 9)) (storew (wt slot) n x) (set n (+ n 1))) (set ci (+ ci 1)))
  (if (= slot 1) (set cnt1 n) (set cnt2 n)))
(fn parse () (x)
  (set ci cs) (noise) (when (not (< ci ce)) (return 0)) (set x (w ci)) (set sure 0)
  (when (and (flag x 16) (= (+ ci 1) ce)) (set pend 0) (return (perform 10 (loadb x 5) 0)))
  (when (and pend (not (flag x 64))) (return (answer)))
  (set pend 0)
  (when (not (flag x 64)) (print "That doesn't start with an action I know. Try LOOK, TAKE, OPEN or HELP." nl) (return 0))
  (set vb (loadb x 6)) (set vword ci) (set ci (+ ci 1)) (noise)
  (set p1 0) (set p2 0) (set cnt1 0) (set cnt2 0) (set multi 0) (set nobj 0)
  (when (and (= vb 10) (flag (w ci) 16) (= (+ ci 1) ce)) (return (perform 10 (loadb (w ci) 5) 0)))
  (when (and (< ci ce) (flag (w ci) 8)) (set p1 (w ci)) (set ci (+ ci 1)))
  (phrase 1 0)
  (while (and (< ci ce) (= (w ci) 'and ',)) (when cnt1 (set multi 1) (when (not (push)) (return 0))) (set ci (+ ci 1)) (phrase 1 0))
  (when (and multi cnt1) (when (not (push)) (return 0)))
  (when (< ci ce) (set p2 (w ci)) (set ci (+ ci 1)) (when (and (< ci ce) (flag (w ci) 8)) (set ci (+ ci 1))) (phrase 2 0))
  (return (finish)))
(fn push () (o) (set o (resolve 1)) (when (not o) (set pend 0) (return 0)) (when (< nobj 15) (storeb objs nobj o) (set nobj (+ nobj 1))) (return 1))
(fn answer () () (if (= pend 1) (phrase aslot (cnt aslot)) (phrase (- pend 1) 0)) (when (= pend 1) (set sure 1)) (set pend 0) (return (finish)))
(fn isword (o x) (t n) (set t (prop o WORDS)) (when (not t) (return 0)) (set n (loadw t 0)) (while n (when (= (loadw t n) x) (return 1)) (set n (- n 1))) (return 0))
(fn matches (o slot) (n t) (set n (cnt slot)) (set t (wt slot)) (while n (set n (- n 1)) (when (not (isword o (loadw t n))) (return 0))) (return 1))
(fn prefer (o slot) ()
  (when (= slot 1) (when (= vb 4) (return (and (not (in o 1)) (not (has o SCEN)) (not (has o PERSON))))) (when (= vb 5 16 17 18 19 37) (return (in o 1))))
  (return 1))
(fn resolve (slot) (o best n x y)
  (set x (loadw (wt slot) 0))
  (when (= (cnt slot) 1)
    (when (= x 'it 'them 'him 'her) (when itobj (when (inscope itobj) (return itobj))) (print "I'm not sure what you're referring to." nl) (return 0))
    (when (= x 'me 'myself 'self 'yourself) (return 1)))
  (set o FIRST)
  (while (not (> o LAST))
    (when (and (matches o slot) (inscope o)) (set y (+ 1 (prefer o slot))) (if (> y x1) (do (set x1 y) (set best o) (set n 1)) (when (= y x1) (set n (+ n 1)))))
    (set o (+ o 1)))
  (set y x1) (set x1 0)
  (when (not best) (print "You can't see any such thing." nl) (return 0))
  (when (or (= n 1) sure) (return best))
  (print "Which do you mean, ") (set o FIRST)
  (while (not (> o LAST)) (when (and (matches o slot) (inscope o)) (when (= (+ 1 (prefer o slot)) y) (the o) (set n (- n 1)) (if (= n 1) (print " or ") (when n (print ", "))))) (set o (+ o 1)))
  (print "?" nl) (set pend 1) (set aslot slot) (return 0))
(global x1)
(fn remap () ()
  (when (= vb 26) (when (or (= p1 'on) (= p2 'on)) (set vb 12)) (when (or (= p1 'off) (= p2 'off)) (set vb 13)))
  (when (and (= vb 1) cnt1) (if (= p1 'in 'inside 'into 'under 'behind 'through) (set vb 32) (set vb 2)))
  (when (= vb 4) (when (or (= p1 'off) (and (= p2 'off) (not cnt2))) (set vb 15)) (when (= p2 'from) (set cnt2 0))
    (if cnt1 (when (= p1 'in 'on 'into) (set vb 31)) (do (when (= p1 'in) (set vb 31)) (when (= p1 'out 'off) (set vb 39)) (when (= p1 'up) (set vb 34)))))
  (when (= vb 5 16) (when (and cnt2 (= p2 'on 'onto)) (set vb 17)) (when (and cnt2 (= p2 'in 'into 'inside)) (set vb 16)) (when (or (= p1 'down) (= p2 'down)) (set vb 5)) (when (and (= p1 'on) (not cnt2)) (set vb 14)) (when (and (= p2 'on) (not cnt2)) (set vb 14)))
  (when (and (= vb 10) cnt1) (set vb 31)) (when (and (= vb 20) (= p2 'about)) (set cnt2 0))
  (when (and (= vb 34) (not cnt1) (= p1 'down)) (set vb 62)))
(fn ask () () (print "What do you want to ") (printword vword) (when (= vb 32) (print " in")) (when (= vb 20) (print " to")) (print "?" nl) (set pend 2) (return 0))
(fn finish () (need i r)
  (remap) (when (= vb 62) (return (perform 10 22 0)))
  (set need (loadb vneed vb))
  (when (and cnt1 (= (loadw w1 0) 'all 'everything)) (when (= vb 4 5) (return (doall))) (print "You can't do that to everything at once." nl) (return 0))
  (when multi (while (< i nobj) (set r (loadb objs i)) (name r) (print ": ") (perform vb r 0) (when (or over stepped) (return 1)) (set i (+ i 1))) (return 1))
  (set n1 0) (set n2 0)
  (when (and cnt1 (not need)) (print "I understood the first word, but not the rest." nl) (return 0))
  (if cnt1 (do (set n1 (resolve 1)) (when (not n1) (return 0))) (when (= need 1 2) (return (ask))))
  (if cnt2 (do (set n2 (resolve 2)) (when (not n2) (return 0)))
    (when (= need 2) (print "What do you want to ") (printword vword) (print " " (the n1)) (if (= vb 16) (print " in") (if (= vb 17) (print " on") (print " to"))) (print "?" nl) (set pend 3) (return 0)))
  (return (perform vb n1 n2)))
(fn doall () (o r n) (set o FIRST)
  (when (not litnow) (when (= vb 4) (print "It's too dark to see." nl) (return 0)))
  (while (not (> o LAST))
    (set r 0) (if (= vb 5) (when (and (in o 1) (not (has o WORN))) (set r 1)) (when (and (in o here) (not (has o SCEN)) (not (has o FIXED)) (not (has o PERSON))) (set r 1)))
    (when r (set n (+ n 1)) (name o) (print ": ") (perform vb o 0) (when (or over stepped) (return 1)))
    (set o (+ o 1)))
  (when (not n) (if (= vb 4) (print "There's nothing here to take." nl) (print "You aren't holding anything." nl))) (return n))
(fn perform (v a b) ()
  (when (= v 45) (when (not lv) (print "There's nothing to repeat." nl) (return 0)) (return (perform lv la lb)))
  (when (and (> v 39) (< v 47)) (meta v) (return 1))
  (when (and (!= v 10) (not (< a FIRST))) (set itobj a))
  (set lv v) (set la a) (set lb b) (set stepped 0)
  (when (not (before v a b)) (when (standard v a b) (when (not over) (after v a b))))
  (endturn) (return 1))
(fn endturn () (l) (when over (return 0)) (set turns (+ turns 1)) (everyturn)
  (set l (islit)) (when (and litnow (not l)) (print "It is now too dark to see." nl)) (when (and l (not litnow)) (set litnow l) (print nl) (look)) (set litnow l))

; choice scenes
(fn digits () (n p v) (when (not nw) (return 0)) (set n (loadb pbuf 4)) (set p (loadb pbuf 5))
  (while n (when (or (< (loadb ibuf p) 48) (> (loadb ibuf p) 57)) (return 0)) (set v (+ (* v 10) (- (loadb ibuf p) 48))) (set p (+ p 1)) (set n (- n 1)) (when (> v 99) (return 0))) (return v))
(fn askchoice (c) (v)
  (while 1 (print nl ">") (getline) (set v (digits))
    (when (and (> v 0) (not (> v c))) (set turns (+ turns 1)) (return (loadb ctab v)))
    (set v 0) (when (flag (w 1) 64) (set v (loadb (w 1) 6)))
    (if (= v 41 42 43 44) (meta v) (do (print "Please choose a number from 1 to " (num c) "." nl)))))
(fn playscene (s) () (while (and s (not over)) (set s (call (loadw scenes s)))) (set wi 99) (return 1))

(fn ending () ()
  (print nl "*** ") (if overmsg (prints overmsg) (if (= over 1) (print "You have won") (if (= over 2) (print "You have died") (print "The End")))) (print " ***" nl)
  (when MAXSCORE (meta 40))
  (while 1 (print nl "Would you like to RESTART, RESTORE or QUIT?" nl ">") (getline)
    (when (= (w 1) 'restart) (restart)) (when (= (w 1) 'quit 'q) (quit)) (when (= (w 1) 'restore) (meta 42))))
(fn boot () ()
  (set here START) (when ROOMS (move 1 here))
  (banner) (set litnow 1)
  (when STARTSCENE (playscene STARTSCENE))
  (when (and (not over) (not ROOMS)) (set over 3))
  (when (not over) (when STARTSCENE (print nl)) (when (not stepped) (set litnow (islit)) (look) (when (not (has here VISITED)) (give here VISITED) (addscore (prop here POINTS))) (onenter)) (set stepped 0) (onstart))
  (while (not over) (print nl ">") (getline) (if nw (while (and (not (> wi nw)) (not over)) (clause)) (print "Pardon?" nl)))
  (ending))
`;

/* ---------- project to story ---------- */
const KINDS = ['item', 'scenery', 'container', 'surface', 'door', 'person'];
function newProject(choice) {
  const id = 'p' + Date.now().toString(36);
  return choice ? { id, title: 'Untitled story', author: '', intro: '', start: 's1', next: 2, rooms: [], things: [], rules: [], scenes: [{ id: 's1', name: 'Beginning', text: 'Your story starts here.', choices: [] }] }
    : { id, title: 'Untitled adventure', author: '', intro: '', start: 'r1', next: 2, rooms: [{ id: 'r1', name: 'First Room', desc: 'Describe this place.', exits: {}, x: 0, y: 0, z: 0 }], things: [], rules: [], scenes: [] };
}
const nameWords = t => ZText.plain((t.name || '') + ' ' + (t.words || '')).toLowerCase().split(/[^a-z0-9'-]+/).filter(w => w && !NOISE.split(' ').includes(w));
function flagNames(p) {
  const s = new Set(), add = x => { if (x && x.flag && x.flag.trim()) s.add(x.flag.trim().toLowerCase()); };
  for (const r of p.rules) { (r.ifs || []).forEach(add); (r.then || []).forEach(add); }
  for (const c of p.scenes) { (c.then || []).forEach(add); for (const o of c.choices) { (o.ifs || []).forEach(add); (o.then || []).forEach(add); } }
  for (const r of p.rooms) Object.values(r.exits).forEach(add);
  return [...s];
}
function maxScore(p) { let n = 0; for (const o of [...p.rooms, ...p.things]) n += Math.max(0, +o.points || 0); for (const r of p.rules) for (const a of r.then || []) if (a.do === 'score') n += Math.max(0, +a.n || 0); for (const c of p.scenes) for (const a of [...(c.then || []), ...c.choices.flatMap(o => o.then || [])]) if (a.do === 'score') n += Math.max(0, +a.n || 0); return n; }

function buildStory(p, opts = {}) { // opts: start (room or scene id), hold ([thing ids])
  const c = new ZCompiler(), A = Object.fromEntries(ATTRS.map((n, i) => [n, i])), rooms = p.rooms, things = p.things, S = s => ({ s: String(s || '') });
  Object.assign(c.consts, A, { WORDS: P.WORDS, DESC: P.DESC, FIRSTP: P.FIRST, READP: P.READ, KEYP: P.KEY, POINTS: P.POINTS, SCENEP: P.SCENE });
  ['here', 'score', 'turns', 'junk'].forEach(g => c.global(g));
  // numbers: 1 the player, 2 the room container, then rooms, then things
  const num = new Map(), rb = 3, tb = rb + Math.max(1, rooms.length); rooms.forEach((r, i) => num.set(r.id, rb + i)); things.forEach((t, i) => num.set(t.id, tb + i));
  const scene = new Map(p.scenes.map((s, i) => [s.id, i + 1])), flags = flagNames(p), once = [];
  const need = (id, what) => { const n = num.get(id) || 0; if (!n) throw Error(what + ' refers to something that was deleted or not chosen yet'); return n; };
  const flagNo = f => { const i = flags.indexOf(String(f || '').trim().toLowerCase()); if (i < 0) throw Error('a fact has no name yet'); return i + 1; };
  const startId = opts.start || p.start, startRoom = num.get(startId) || num.get(p.startRoom) || (rooms.length ? rb : 0), startScene = scene.get(startId) || 0;
  Object.assign(c.consts, { FIRST: tb, LAST: tb + things.length - 1, START: startRoom || rb, ROOMS: rooms.length ? 1 : 0, STARTSCENE: startScene, MAXSCORE: maxScore(p) });
  // vocabulary
  const vneed = new Array(256).fill(0), verbNo = {}; let custom = 64;
  for (const v in VERBS) { const [n, k, words] = VERBS[v]; verbNo[v] = n; vneed[n] = k; for (const w of words.split(' ').filter(Boolean)) c.word(w, 64, 0, n); }
  for (const d in DIRWORDS) for (const w of DIRWORDS[d].split(' ')) c.word(w, 16 | 3, +d);
  PREPS.split(' ').forEach(w => c.word(w, 8)); NOISE.split(' ').forEach(w => c.word(w, 4)); ['.', ',', 'and', 'then', 'all', 'everything'].forEach(w => c.word(w));
  for (const r of p.rules) if (r.on === 'action' && r.verb === 'other') {
    const ws = ZText.plain(r.words || '').toLowerCase().split(/[^a-z0-9'-]+/).filter(Boolean); if (!ws.length) throw Error('a rule is missing its action word');
    const k = 'own:' + ws[0]; if (!verbNo[k]) { if (custom > 254) throw Error('too many new action words'); verbNo[k] = custom; vneed[custom++] = 3; } r_no.set(r, verbNo[k]); for (const w of ws) c.word(w, 64, 0, verbNo[k]);
  }
  c.array('vneed', 256, vneed);
  // objects
  const wordTable = (key, ws) => { const u = [...new Set(ws)]; c.table(key, [u.length, ...u.map(w => c.word(w, 128))]); return { fix: 'table', key }; };
  const text = s => c.str(String(s).trim());
  c.object({ name: 'yourself', parent: startRoom || 0, attrs: [A.SCEN, A.PROPER, A.TOUCH] });
  c.object({ name: 'rooms' });
  if (!rooms.length) c.object({ name: p.title || 'Story' });
  for (const r of rooms) {
    const props = {}; if (r.desc && r.desc.trim()) props[P.DESC] = text(r.desc); if (+r.points) props[P.POINTS] = [(+r.points >> 8) & 255, +r.points & 255];
    for (const d in r.exits) {
      const e = r.exits[d];
      if (e.to) { const to = need(e.to, 'an exit from ' + r.name); props[d] = e.door ? [to, need(e.door, 'a door in ' + r.name), 0, 0, 0] : e.flag && e.flag.trim() ? [to, flagNo(e.flag), e.msg && e.msg.trim() ? text(e.msg) : 0, ...(e.msg && e.msg.trim() ? [] : [0])] : [to]; }
      else if (e.msg && e.msg.trim()) props[d] = text(e.msg);
    }
    c.object({ name: r.name || 'Somewhere', parent: 2, attrs: r.dark ? [A.DARK] : [], props });
  }
  for (const t of things) {
    const at = [], has = (k, ...a) => { if (t[k]) at.push(...a); }, name = (t.name || 'thing').trim(), proper = /^[A-Z]/.test(name) || t.proper;
    if (proper) at.push(A.PROPER); if (/^[aeiou]/i.test(name)) at.push(A.AN); has('plural', A.PLURAL);
    if (t.kind === 'scenery' || t.quiet) at.push(A.SCEN); if (t.kind === 'person') at.push(A.PERSON, A.FIXED);
    if (t.kind === 'container') { at.push(A.CONT); if (t.openable) at.push(A.OPENABLE); if (!t.openable || t.open) at.push(A.OPEN); has('clear', A.TRANS); }
    if (t.kind === 'surface') at.push(A.SURF); if (t.kind === 'door') { at.push(A.DOOR, A.OPENABLE, A.SCEN); has('open', A.OPEN); }
    if ((t.kind === 'container' && t.openable) || t.kind === 'door') if (t.locked) { at.push(A.LOCKED); const i = at.indexOf(A.OPEN); if (i >= 0) at.splice(i, 1); }
    has('fixed', A.FIXED); has('wear', A.WEAR); has('edible', A.EDIBLE); has('drink', A.DRINK); has('light', A.LAMP); has('switch', A.SWITCH); if (t.switch && t.on) at.push(A.ON);
    const props = { [P.WORDS]: wordTable('w_' + t.id, nameWords(t)) };
    if (t.desc && t.desc.trim()) props[P.DESC] = text(t.desc); if (t.first && t.first.trim() && t.kind !== 'scenery') props[P.FIRST] = text(t.first); if (t.read && t.read.trim()) props[P.READ] = text(t.read);
    if (t.key) props[P.KEY] = [need(t.key, 'the key for ' + name)]; if (+t.points) props[P.POINTS] = [(+t.points >> 8) & 255, +t.points & 255]; if (t.scene && scene.has(t.scene)) props[P.SCENE] = [scene.get(t.scene)];
    const held = (opts.hold || []).includes(t.id) || t.loc === 'player';
    c.object({ name, attrs: held ? [...at, A.TOUCH] : at, props, parent: t.kind === 'door' ? 0 : held ? 1 : t.loc ? num.get(t.loc) || 0 : 0 });
  }
  // conditions and results
  const fl = i => ['loadb', 'flags', i];
  const cond = (x, where) => {
    const o = () => need(x.a, where);
    switch (x.if) {
      case 'has': return ['held', o()]; case 'hasnt': return ['not', ['held', o()]]; case 'here': return ['reach', o()]; case 'nothere': return ['not', ['reach', o()]];
      case 'at': return ['=', 'here', need(x.a, where)]; case 'notat': return ['!=', 'here', need(x.a, where)]; case 'in': return ['in', o(), need(x.b, where)];
      case 'flag': return fl(flagNo(x.flag)); case 'notflag': return ['not', fl(flagNo(x.flag))]; case 'count': return ['not', ['<', fl(flagNo(x.flag)), +x.n || 0]];
      case 'open': return ['has', o(), 'OPEN']; case 'closed': return ['not', ['has', o(), 'OPEN']]; case 'locked': return ['has', o(), 'LOCKED']; case 'on': return ['has', o(), 'ON']; case 'off': return ['not', ['has', o(), 'ON']]; case 'worn': return ['has', o(), 'WORN'];
      case 'visited': return ['has', need(x.a, where), 'VISITED']; case 'chance': return ['not', ['>', ['random', 100], +x.n || 50]];
    }
    throw Error(where + ' has an unfinished condition');
  };
  const say = s => { s = String(s || '').trim(); return !s ? ['do'] : s.length < 24 ? ['print', S(ZText.plain(s)), 'nl'] : ['do', ['prints', S(s)], ['print', 'nl']]; };
  const act = (x, where) => {
    const o = () => need(x.a, where);
    switch (x.do) {
      case 'say': return say(x.text); case 'score': return ['addscore', +x.n || 0];
      case 'move': return ['do', x.to === 'player' ? ['move', o(), 1] : x.to === 'here' ? ['move', o(), 'here'] : x.to === 'nowhere' || !x.to ? ['remove', o()] : ['move', o(), need(x.to, where)], ['give', o(), 'TOUCH'], ...(x.to === 'player' ? [] : [['ungive', o(), 'WORN']])];
      case 'goto': return ['moveto', need(x.a, where)]; case 'scene': { const n = scene.get(x.a); if (!n) throw Error(where + ' starts a scene that isn’t chosen yet'); return ['playscene', n]; }
      case 'set': return ['storeb', 'flags', flagNo(x.flag), 1]; case 'clear': return ['storeb', 'flags', flagNo(x.flag), 0]; case 'add': return ['storeb', 'flags', flagNo(x.flag), ['+', fl(flagNo(x.flag)), 1]];
      case 'open': return ['do', ['ungive', o(), 'LOCKED'], ['give', o(), 'OPEN']]; case 'close': return ['ungive', o(), 'OPEN']; case 'lock': return ['do', ['ungive', o(), 'OPEN'], ['give', o(), 'LOCKED']]; case 'unlock': return ['ungive', o(), 'LOCKED'];
      case 'on': return ['give', o(), 'ON']; case 'off': return ['ungive', o(), 'ON'];
      case 'win': case 'lose': case 'end': return ['do', ...(x.text && x.text.trim() ? [['set', 'overmsg', S(x.text.trim())]] : []), ['set', 'over', { win: 1, lose: 2, end: 3 }[x.do]]];
    }
    throw Error(where + ' has an unfinished result');
  };
  const all = (ifs, where) => ['and', ...(ifs.length ? ifs : [1]).map(x => x === 1 ? ['=', 1, 1] : Array.isArray(x) ? x : cond(x, where))];
  const acts = (list, where) => (list || []).flatMap(x => [['when', ['not', 'over'], act(x, where)]]);
  const onceFlag = () => { once.push(1); return flags.length + once.length; };
  // rules
  const groups = { before: [], after: [], onenter: [], everyturn: [], onstart: [] };
  p.rules.forEach((r, i) => {
    const where = 'Rule ' + (i + 1), ifs = [], name = 'rule' + i;
    if (r.on === 'action') {
      ifs.push(['=', 'v', r.verb === 'other' ? r_no.get(r) : verbNo[r.verb] || 0]); if (!r.verb) throw Error(where + ' has no action chosen yet');
      if (r.verb === 'put in' || r.verb === 'put on') ifs[0] = ['=', 'v', 16, 17];
      if (r.a) ifs.push(['=', 'a', need(r.a, where)]); if (r.b) ifs.push(['=', 'b', need(r.b, where)]);
    } else if (r.on === 'enter') { if (r.a) ifs.push(['=', 'here', need(r.a, where)]); }
    const list = [...ifs, ...(r.ifs || []).map(x => cond(x, where))], f = r.once ? onceFlag() : 0; if (f) list.push(['not', fl(f)]);
    c.load([['fn', name, ['v', 'a', 'b'], [], ['when', all(list, where), ...(f ? [['storeb', 'flags', f, 1]] : []), ...acts(r.then, where), ['return', 1]], ['return', 0]]]);
    groups[{ action: r.also ? 'after' : 'before', enter: 'onenter', turn: 'everyturn', start: 'onstart' }[r.on]].push(name);
  });
  for (const g in groups) c.load([['fn', g, ['v', 'a', 'b'], [], ...groups[g].map(n => ['when', ['not', 'over'], g === 'before' ? ['when', [n, 'v', 'a', 'b'], ['return', 1]] : [n, 'v', 'a', 'b']]), ['return', 0]]]);
  // scenes
  p.scenes.forEach((s, i) => {
    const where = 'Scene “' + s.name + '”', body = [say(s.text), ...acts(s.then, where), ['when', 'over', ['return', 0]], ['set', 'c', 0]], picks = [];
    if (s.choices.length > 30) throw Error(where + ' has more than 30 choices');
    s.choices.forEach((o, k) => {
      const f = o.once ? onceFlag() : 0, list = [...(o.ifs || []).map(x => cond(x, where)), ...(f ? [['not', fl(f)]] : [])];
      const show = ['do', ['set', 'c', ['+', 'c', 1]], ['storeb', 'ctab', 'c', k + 1], ['when', ['=', 'c', 1], ['print', 'nl']], ['print', ['num', 'c'], S('. ' + ZText.plain((o.text || 'Continue').trim().replace(/\s+/g, ' '))), 'nl']];
      body.push(list.length ? ['when', all(list, where), show] : show);
      const to = o.to ? scene.get(o.to) : 0; if (o.to && !to) throw Error(where + ' has a choice leading to a deleted scene');
      picks.push(['when', ['=', 'n', k + 1], ...(f ? [['storeb', 'flags', f, 1]] : []), ...acts(o.then, where), ['return', to || 0]]);
    });
    body.push(['when', ['=', 'c', 0], ['return', 0]], ['set', 'n', ['askchoice', 'c']], ...picks, ['return', 0]);
    c.load([['fn', 'scene' + i, [], ['c', 'n'], ...body]]);
  });
  c.table('scenes', [0, ...p.scenes.map((s, i) => ({ fix: 'fn', key: 'scene' + i }))]);
  c.load([['fn', 'banner', [], [], ...(p.intro && p.intro.trim() ? [say(p.intro), ['print', 'nl']] : []), ['print', S(ZText.plain(p.title || 'Untitled')), 'nl', ...(p.author && p.author.trim() ? [S('An interactive story by ' + ZText.plain(p.author.trim())), 'nl'] : []), 'nl']]]);
  c.array('flags', Math.min(256, flags.length + once.length + 2)); if (flags.length + once.length > 250) throw Error('More than 250 facts and one-time rules');
  c.load(LIBRARY);
  const d = new Date(), two = n => String(n).padStart(2, '0');
  return c.build({ serial: two(d.getFullYear() % 100) + two(d.getMonth() + 1) + two(d.getDate()) });
}
const r_no = new WeakMap(); // action numbers given to an author's own action words
if (typeof module !== 'undefined') module.exports = { buildStory, newProject, VERBS, DIRWORDS, nameWords, flagNames, maxScore, KINDS, META };
