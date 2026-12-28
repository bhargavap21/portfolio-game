/** What the city's shops sell. Generic, made-up trades: no real names, and nothing here is about Bhargava. */
export type Trade = "cafe" | "grocery" | "books" | "noodles" | "laundry" | "barber" | "hardware" | "bakery" | "florist" | "antiques" | "radio";

export type Item = {
  name: string;
  price: number;
  /** Said by whoever is behind the counter as they hand it over. */
  line: string;
  /** What it does for you: a spring in your step for a while, or something to hold. */
  boost?: number;
  hold?: "cup" | "bag" | "book" | "box";
};

type Info = {
  /** What it is, in a word, for prompts ("the laundry"). */
  what: string;
  /** Brand names nobody else in the city has. All invented. */
  brands: string[];
  /** How a coined name is finished ("Tamsley" + "Provisions"), and the small line under a sign. */
  endings: string[];
  tags: string[];
  /** How often there is an awning, 0..1. */
  awning: number;
  counter: string;
  hello: string[];
  chat: string[];
  items: Item[];
};

export const TRADES: Record<Trade, Info> = {
  cafe: {
    what: "cafe",
    brands: ["Slow Kettle", "Third Cup", "Little Harbor Coffee", "Bean & Gone", "Morning Shift", "The Warm Mug", "Paper Crane Coffee", "Doubleshot Dan's", "Crema Street", "Grounded", "Steam & Stone", "Two Sugars"],
    endings: ["Coffee", "Espresso", "Coffee Bar", "Roasters"],
    tags: ["coffee all day", "roasted on the block", "espresso · cakes", "sit a while"],
    awning: 0.7,
    counter: "the cafe counter",
    hello: ["Hi, what can I get you?", "Morning. Coffee?", "Sit anywhere you like."],
    chat: ["The croissants go first, so don't wait.", "That corner table gets the best light.", "Best people-watching in the city, this window."],
    items: [
      { name: "Flat white", price: 4, line: "One flat white. Careful, it's hot.", boost: 45, hold: "cup" },
      { name: "Croissant", price: 3, line: "Still warm. Here you go.", hold: "bag" },
      { name: "Double espresso", price: 3, line: "That'll wake you up.", boost: 75, hold: "cup" },
    ],
  },
  grocery: {
    what: "grocery",
    brands: ["Green Basket", "Corner Crate", "Penny Orchard", "Sunny Pear Market", "Fig & Fennel", "The Full Pantry", "Good Radish", "Daily Peel", "Lemon Tree Foods", "Crisp & Co", "Ripe", "Night Owl Grocer"],
    endings: ["Market", "Provisions", "Grocers", "Fine Foods"],
    tags: ["fresh every morning", "fruit · veg · dry goods", "open late", "picked today"],
    awning: 0.85,
    counter: "the till",
    hello: ["Hello! Shout if you can't find something.", "Hey. Lemons are in."],
    chat: ["Delivery comes at five. You should see this place at four fifty.", "Bags are under the counter."],
    items: [
      { name: "Bag of lemons", price: 3, line: "Good ones, those.", hold: "bag" },
      { name: "Bottle of water", price: 2, line: "Cold one from the back.", boost: 25 },
      { name: "Sandwich", price: 6, line: "Made this morning.", hold: "bag" },
    ],
  },
  books: {
    what: "bookshop",
    brands: ["Dog-Eared", "Second Chapter", "The Quiet Page", "Ink & Ivory", "Loose Leaf Books", "Paper Lantern Books", "Footnote", "Spine & Co", "The Last Paragraph", "Marginalia", "Plot Twist", "Overdue"],
    endings: ["Books", "Booksellers", "& Daughters, Books", "Used Books"],
    tags: ["new and used", "read first, buy later", "books bought and sold", "three floors of stories, one floor of shop"],
    awning: 0.35,
    counter: "the book counter",
    hello: ["Hi. Take your time.", "Looking for anything in particular?"],
    chat: ["Nobody minds if you read a chapter first. Sit down.", "The good chair's at the back."],
    items: [
      { name: "A used paperback", price: 5, line: "Oh, that one's good. No spoilers.", hold: "book" },
      { name: "A city map", price: 2, line: "Or press M. But paper's nicer.", hold: "book" },
      { name: "A mystery, wrapped", price: 8, line: "No idea what's in it. That's the point.", hold: "box" },
    ],
  },
  noodles: {
    what: "noodle bar",
    brands: ["Golden Ladle", "Slurp Society", "Red Pepper Alley", "Long Noodle", "Steam Dragon", "Lucky Broth", "Pull & Fold", "Midnight Ramen Club", "Ninth Bowl", "Chili Lantern", "Wok & Wander", "Big Bowl Theory"],
    endings: ["Noodles", "Noodle House", "Kitchen", "Ramen"],
    tags: ["hand pulled daily", "broth since 4 am", "open till late", "dumplings · noodles · tea"],
    awning: 0.5,
    counter: "the noodle bar",
    hello: ["Take a stool, it's quick.", "Hungry?"],
    chat: ["Broth's been on since four this morning.", "Everyone says they can handle the hot one."],
    items: [
      { name: "Beef noodles", price: 9, line: "Eat it while it's hot.", boost: 60, hold: "box" },
      { name: "Dumplings", price: 6, line: "Six. Fine, seven.", boost: 40, hold: "box" },
      { name: "Hot tea", price: 2, line: "On the house next time.", hold: "cup" },
    ],
  },
  laundry: {
    what: "laundry",
    brands: ["Spin Cycle", "Bubble & Squeak", "Lost Sock", "Suds Yard", "Clean Slate", "The Soap Opera", "Tumble Town", "Bright Whites", "Fold & Behold", "Rinse Repeat", "Washday Blues", "Fresh Load"],
    endings: ["Laundry", "Wash & Fold", "Coin Wash", "Launderette"],
    tags: ["wash · dry · fold", "same day service", "coin and card", "open 24 hours"],
    awning: 0.2,
    counter: "the laundry counter",
    hello: ["Machines at the back are free.", "Need change?"],
    chat: ["Somebody left one sock again. Always one.", "The third dryer runs hot."],
    items: [
      { name: "A wash", price: 3, line: "Forty minutes. There's a bench." },
      { name: "Soap powder", price: 2, line: "Half a cup. Half." , hold: "box" },
      { name: "Wash and fold", price: 12, line: "Pressed too. You look sharper already.", hold: "bag" },
    ],
  },
  barber: {
    what: "barber",
    brands: ["Sharp Side", "The Clean Fade", "Close Shave Club", "Old Tom's Chair", "Razor & Rye", "Short Back & Sides", "Crown & Comb", "Hair Apparent", "The Neat Part", "Scissor Sons", "Good Stubble", "Next Please"],
    endings: ["Barbers", "& Sons, Barbers", "Barber Shop", "Cuts"],
    tags: ["cuts · shaves", "walk right in", "hot towels", "no appointment needed"],
    awning: 0.3,
    counter: "the barber",
    hello: ["You're next, if you like.", "Have a seat."],
    chat: ["Honestly? I wouldn't change a thing up there.", "Twenty years, same chair."],
    items: [
      { name: "A trim", price: 15, line: "Just the ends. Can't improve on those curls.", boost: 30 },
      { name: "Hot towel", price: 5, line: "Two minutes. Best two minutes of the day.", boost: 30 },
    ],
  },
  hardware: {
    what: "hardware store",
    brands: ["Nuts & Dolts", "Righty Tighty", "The Brass Hinge", "Square Peg Tools", "Hammer & Tack", "Fixit Row", "Bolt Action Hardware", "Measure Twice", "The Tool Crib", "Handy Annie's", "Ten Penny Nail", "Level Best"],
    endings: ["Hardware", "Tools & Paint", "Ironmongers", "Builders' Supply"],
    tags: ["keys cut", "tools · paint · advice", "if we don't have it, you don't need it", "screws by the pound"],
    awning: 0.25,
    counter: "the hardware counter",
    hello: ["What are we fixing?", "Aisle's a squeeze, mind the ladder."],
    chat: ["Measure twice.", "If it moves and shouldn't: tape. If it doesn't and should: oil."],
    items: [
      { name: "A roll of tape", price: 4, line: "Fixes most things.", hold: "bag" },
      { name: "A spare key", price: 3, line: "Cut while you wait." },
      { name: "A tin of paint", price: 14, line: "That green? Good choice.", hold: "bag" },
    ],
  },
  bakery: {
    what: "bakery",
    brands: ["Rise & Shine", "The Daily Crumb", "Flour Child", "Golden Crust", "Proof", "Knead to Know", "Butter Half", "Oven Street", "Sweet Batch", "The Upper Crust Co", "Loaf Story", "Sugar Mill"],
    endings: ["Bakery", "Patisserie", "Bread", "Bakehouse"],
    tags: ["bread · cakes · pies", "baked here overnight", "warm till noon", "sourdough daily"],
    awning: 0.65,
    counter: "the bakery counter",
    hello: ["Morning! It's all still warm.", "What'll it be?"],
    chat: ["The baguettes go by eleven.", "Oven's been on since three."],
    items: [
      { name: "Croissant", price: 3, line: "Mind the crumbs.", boost: 25, hold: "bag" },
      { name: "Baguette", price: 4, line: "You'll eat the end before you're home. Everyone does.", hold: "bag" },
      { name: "Slice of carrot cake", price: 5, line: "Good choice. It counts as a vegetable.", boost: 40, hold: "box" },
    ],
  },
  florist: {
    what: "florist",
    brands: ["Wild Stem", "Petal Pushers", "The Potting Shed", "Fern & Fable", "Bloom Room", "Moss & Marigold", "Leaf It To Us", "The Green Hour", "Stem Theory", "Rosy Outlook", "Thistle & Twine", "Overgrown"],
    endings: ["Flowers", "Florist", "Plants", "Garden Room"],
    tags: ["flowers · plants · pots", "cut this morning", "we water, you enjoy", "bouquets while you wait"],
    awning: 0.55,
    counter: "the flower counter",
    hello: ["Hello! Mind the buckets.", "For someone, or for you?"],
    chat: ["That one only needs water when you remember it.", "The tall fern's been here longer than I have."],
    items: [
      { name: "A bunch of flowers", price: 9, line: "They'll love them.", hold: "bag" },
      { name: "A small succulent", price: 6, line: "Very hard to kill. Not impossible.", hold: "box" },
    ],
  },
  antiques: {
    what: "antiques shop",
    brands: ["Yesterday's", "The Dusty Attic", "Curio & Clock", "Odd Fellows' Finds", "Velvet Hare", "Old Gold", "The Magpie Room", "Brass Monkey Antiques", "Once Upon a Chair", "Relic Row", "Tick Tock Trading", "Second Wind"],
    endings: ["Antiques", "Curiosities", "Clocks & Curios", "Trading Post"],
    tags: ["bought · sold · mended", "clocks our speciality", "everything has a past", "please do touch"],
    awning: 0.2,
    counter: "the antiques desk",
    hello: ["Have a rummage.", "Everything in here has a story. Some of them are true."],
    chat: ["That clock runs eight minutes fast. Always has.", "The bust? No idea who he is. I call him Gary."],
    items: [
      { name: "A brass vase", price: 18, line: "Lovely thing. I'll wrap it.", hold: "box" },
      { name: "A mystery key", price: 4, line: "Opens something, somewhere.", hold: "bag" },
      { name: "An old postcard", price: 2, line: "Read the back. It's a good one." },
    ],
  },
  radio: {
    what: "record and radio shop",
    brands: ["Static", "Needle & Groove", "The Dial", "Signal & Noise", "B-Side", "Rabbit Ears", "Warm Tubes", "High Fidelity Hal's", "Spin Doctor", "Loud Quiet Loud", "Channel Nine Repairs", "Volume Eleven"],
    endings: ["Records", "Radio & TV", "Sound", "Repairs"],
    tags: ["records · radios · repairs", "we fix what others bin", "turn it up", "tapes bought"],
    awning: 0.15,
    counter: "the repair desk",
    hello: ["Hey. Bins are alphabetical, more or less.", "If it hums, I can fix it."],
    chat: ["All those sets work. Nothing's on, but they work.", "Side two's better. It's always side two."],
    items: [
      { name: "A record", price: 12, line: "Great pressing. Play it loud.", hold: "bag" },
      { name: "A mixtape", price: 3, line: "Track four. Trust me.", boost: 50 },
      { name: "A pocket radio", price: 15, line: "Batteries are in it.", hold: "box" },
    ],
  },
};

export const TRADE_IDS = Object.keys(TRADES) as Trade[];
