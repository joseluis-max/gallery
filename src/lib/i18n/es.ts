export interface Dictionary {
  nav: {
    competitions: string;
    portfolio: string;
    allPhotographs: string;
    about: string;
    cart: string;
    account: string;
    signIn: string;
    menu: string;
    close: string;
    viewAll: string;
  };
  home: {
    heroTitle: string;
    heroSubtitle: string;
    heroBody: string;
    featuredTitle: string;
    viewGallery: string;
    recentCompetitions: string;
    /** Three plain facts under the hero. Not marketing — the questions a first-time
     *  visitor actually has before scrolling into the photographs. */
    trustInstant: string;
    trustMethods: string;
    trustOriginal: string;
    /** What a visitor without an account sees where the photographs would be: the
     *  galleries and competitions are for registered visitors only. */
    gateTitle: string;
    gateBody: string;
    gateRegister: string;
    gateSignIn: string;
    /** Chrome of the immersive home page; its *content* is edited in /admin/home. */
    ui: Record<'soundOn' | 'soundOff' | 'scroll' | 'photosCount' | 'competitionsCount' | 'writeEmail' | 'whatsapp' | 'instagram' | 'viewPhoto' | 'signUpCta' | 'meet' | 'gear', string>;
  };
  gallery: {
    title: string;
    allTags: string;
    empty: string;
    addToCart: string;
    removeFromCart: string;
    searchPlaceholder: string;
    searchNoResults: string;
  };
  competitions: {
    title: string;
    intro: string;
    empty: string;
    /** Contains a `{count}` placeholder. */
    photoCount: string;
    backToAll: string;
    allYears: string;
    /** Contains `{competitions}` and `{photos}` placeholders. */
    summary: string;
  };
  portfolio: { title: string; intro: string; empty: string };
  detail: {
    back: string;
    /** Previous / next photograph within the same competition (or the portfolio). */
    prev: string;
    next: string;
    /** Accessible name of the previous/next group. */
    photoNav: string;
    /** The enlarge control on the photograph. Contains a `{title}` placeholder. */
    enlarge: string;
    zoomIn: string;
    zoomOut: string;
    /** Back to the whole photograph fitted to the screen. */
    zoomReset: string;
    specs: { camera: string; lens: string; iso: string; aperture: string; shutter: string; location: string };
    buyDigital: string;
    /** Contains a `{remaining}` placeholder. */
    downloadFree: string;
    /** Free because the photograph's whole competition is free — no `{remaining}`. */
    downloadFreeCompetition: string;
    /** Signed-out visitor on a free competition's photograph. */
    freeCompetitionSignedOut: string;
    /** Note shown on a free competition's photographs and page. */
    freeCompetitionNote: string;
    freeUsedUp: string;
    freeSignedOut: string;
    alreadyYours: string;
    downloadAgain: string;
  };
  about: {
    title: string;
    body: string;
    eyebrow: string;
    contactTitle: string;
    contactLocation: string;
    /** Why someone would write: this site's only inbound channel is event organisers. */
    contactInvite: string;
    portfolioNote: string;
  };
  cart: {
    title: string;
    empty: string;
    total: string;
    checkout: string;
    digitalFile: string;
    remove: string;
    /** Contains a `{count}` placeholder. */
    unavailable: string;
    /** Contains a `{price}` placeholder — the discounted per-photo price. */
    volumeDiscount: string;
    /** Contains `{count}` and `{price}` placeholders. */
    nextTier: string;
    /** Contains `{count}` and `{qty}` placeholders — the label under the tier meter. */
    tierProgress: string;
    /** Contains a `{price}` placeholder — the per-competition cap. */
    eventPack: string;
    /** Contains a `{price}` placeholder — discount-row label once the cap applies. */
    eventPackApplied: string;
    keepShopping: string;
    trustInstant: string;
    /** Contains `{days}` and `{uses}` placeholders. */
    trustLinks: string;
  };
  checkout: {
    /** The three beats of buying, shown above the page so "how much longer" is answerable
     *  without guessing. */
    steps: { cart: string; payment: string; downloads: string };
    orderSummary: string;
    total: string;
    summaryEdit: string;
  };
  /** Direct bank transfer — the only way to pay: the checkout page itself, and the states the
   *  order page shows while a receipt is being reviewed. */
  transfer: {
    /** The payment method's name, as shown on the cart. */
    methodTransfer: string;
    title: string;
    /** Contains an `{amount}` placeholder — the exact figure to transfer. */
    intro: string;
    accountTitle: string;
    bank: string;
    accountType: string;
    accountNumber: string;
    holder: string;
    idNumber: string;
    amount: string;
    /** Contains an `{order}` placeholder — the short order number to type into the bank's
     *  description field, which is what lets the photographer match the money to a pedido. */
    conceptHint: string;
    copy: string;
    copied: string;
    uploadTitle: string;
    uploadHint: string;
    fileLabel: string;
    referenceLabel: string;
    referenceHint: string;
    emailLabel: string;
    emailHint: string;
    submit: string;
    submitting: string;
    reviewNotice: string;
    inReviewTitle: string;
    inReview: string;
    rejectedTitle: string;
    /** Contains a `{reason}` placeholder — what the photographer wrote when refusing it. */
    rejected: string;
    tryAgain: string;
    errors: Record<
      | 'RECEIPT_REQUIRED'
      | 'RECEIPT_TOO_LARGE'
      | 'RECEIPT_TYPE_NOT_ALLOWED'
      | 'TOO_MANY_RECEIPTS'
      | 'INVALID_EMAIL'
      | 'EMAIL_REQUIRED'
      | 'ORDER_NOT_FOUND'
      | 'ORDER_NOT_PENDING'
      | 'UNKNOWN',
      string
    >;
  };
  order: {
    /** Shown on a pending order that has no receipt yet. */
    awaitingReceipt: string;
    completePayment: string;
    /** Heading over the per-item download links shown on a paid order. */
    downloadsTitle: string;
    download: string;
    /** Contains `{days}` and `{uses}` placeholders. */
    downloadsValidity: string;
    /** Contains `{count}` and `{email}` placeholders. */
    emailedTo: string;
    /** Shown instead of `emailedTo` when the order carries no address to send to. */
    noEmail: string;
    /** The three-beat trail down the order page. A transfer sits in `pending` for hours,
     *  so "what has happened so far" is the question this page has to answer. */
    tracking: {
      title: string;
      created: string;
      receiptUploaded: string;
      awaitingPayment: string;
      noReceiptYet: string;
      paymentConfirmed: string;
      released: string;
      pendingRelease: string;
      rejected: string;
    };
    /** Labels the payment method on a paid order. */
    methodLabel: string;
    /** Orders paid through Payphone, which is no longer offered — kept so those receipts
     *  still say how they were paid. */
    methodPayphone: string;
    methodTransfer: string;
  };
  /** Copy for the order-confirmation email. It lives in the dictionary rather than beside
   *  the sender so there is one translation home for the whole product; lib/orderEmail.ts
   *  renders it. */
  email: {
    /** Contains an `{order}` placeholder. */
    subject: string;
    intro: string;
    downloadsTitle: string;
    download: string;
    /** Contains `{days}` and `{uses}` placeholders. */
    validity: string;
    total: string;
    viewOrder: string;
    footer: string;
    /** Sent the moment a comprobante is uploaded. A bank transfer is not confirmed by a
     *  gateway in ten seconds — it waits for a human — so this is what a guest who closes
     *  the tab has to get back to their order with. */
    transferReceived: {
      /** Contains an `{order}` placeholder. */
      subject: string;
      intro: string;
      body: string;
    };
    /** Sent when the photographer refuses a comprobante. Without it, a buyer whose receipt
     *  was unreadable would wait forever for downloads that are never coming. */
    transferRejected: {
      /** Contains an `{order}` placeholder. */
      subject: string;
      intro: string;
      reasonLabel: string;
      retry: string;
    };
    /** The reset link. `ignore` is not filler: it is what tells someone who did not ask
     *  for this that there is nothing to do, which is true — requesting a link changes
     *  nothing until the link is actually used. */
    passwordReset: {
      subject: string;
      intro: string;
      cta: string;
      /** Contains a `{minutes}` placeholder. */
      validity: string;
      ignore: string;
    };
  };
  account: {
    signInTitle: string;
    registerTitle: string;
    accountTitle: string;
    name: string;
    email: string;
    password: string;
    currentPassword: string;
    newPassword: string;
    signIn: string;
    signOut: string;
    register: string;
    noAccount: string;
    haveAccount: string;
    createOne: string;
    profile: string;
    saveProfile: string;
    changePassword: string;
    savedProfile: string;
    savedPassword: string;
    orders: string;
    noOrders: string;
    /** The standing free-download balance, promoted out of the photo page so it is
     *  something an account holder can see and spend. Contains a `{count}` placeholder. */
    freeBalance: string;
    freeBalanceHint: string;
    freeBalanceSpent: string;
    chooseFree: string;
    orderNumber: string;
    date: string;
    status: string;
    total: string;
    viewOrder: string;
    passwordHint: string;
    /** The half of the sign-in screen that carries a photograph rather than a form. */
    heroTitle: string;
    heroBody: string;
    freeOffer: string;
    freeOfferHint: string;
    /** Shown above the sign-in / register form when the visitor was sent there from a page
     *  that needs an account. */
    gateNotice: string;
    /** Forgotten-password recovery. `forgotSent` is deliberately worded as "if an account
     *  exists" rather than "we sent it": the request action answers identically whether or
     *  not the address is registered, and the copy has to match, or the wording becomes the
     *  account-enumeration oracle the action refuses to be. */
    forgotLink: string;
    forgotTitle: string;
    forgotBody: string;
    forgotSubmit: string;
    forgotSent: string;
    forgotSentHint: string;
    backToSignIn: string;
    resetTitle: string;
    resetBody: string;
    resetSubmit: string;
    /** Contains a `{minutes}` placeholder. */
    resetValidity: string;
    /** Shown on the sign-in form after a successful reset, since that is where the reset
     *  page sends people rather than signing them in on the strength of an email link. */
    resetDone: string;
    resetLinkInvalid: string;
    requestNewLink: string;
    errors: Record<
      | 'INVALID_CREDENTIALS'
      | 'TOO_MANY_ATTEMPTS'
      | 'EMAIL_TAKEN'
      | 'INVALID_EMAIL'
      | 'PASSWORD_TOO_SHORT'
      | 'NAME_REQUIRED'
      | 'RESET_TOKEN_INVALID'
      | 'UNKNOWN',
      string
    >;
    statuses: Record<'pending' | 'paid' | 'cancelled' | 'refunded', string>;
  };
  footer: { rights: string };
  notFound: { photoTitle: string; photoBody: string; recentTitle: string };
}

export const es: Dictionary = {
  nav: {
    competitions: 'Competencias',
    portfolio: 'Portafolio',
    allPhotographs: 'Todas las fotografías',
    about: 'Acerca de',
    cart: 'Carrito',
    account: 'Mi cuenta',
    signIn: 'Iniciar sesión',
    menu: 'Menú',
    close: 'Cerrar',
    viewAll: 'Ver todas las competencias',
  },
  home: {
    heroTitle: 'C&C Photography',
    heroSubtitle: 'Fotografía deportiva — Ecuador',
    heroBody: 'Cada competencia se publica como su propia galería, para que quienes corrieron puedan encontrarse.',
    featuredTitle: 'Selección destacada',
    viewGallery: 'Ver todas las fotografías',
    recentCompetitions: 'Competencias recientes',
    trustInstant: 'Descarga al confirmar el pago',
    trustMethods: 'Pago por transferencia bancaria',
    trustOriginal: 'Archivo original, sin marca de agua',
    gateTitle: 'Las fotografías son para usuarios registrados',
    gateBody:
      'Crea una cuenta gratuita para ver la galería de cada competencia, comprar tus fotografías y llevarte 2 descargas gratis.',
    gateRegister: 'Crear cuenta',
    gateSignIn: 'Iniciar sesión',
    ui: {
      soundOn: 'Sonido activado',
      soundOff: 'Activar sonido',
      scroll: 'Desliza',
      photosCount: 'Fotografías publicadas',
      competitionsCount: 'Competencias cubiertas',
      writeEmail: 'Escríbenos',
      whatsapp: 'WhatsApp',
      instagram: 'Instagram',
      viewPhoto: 'Ver fotografía',
      signUpCta: 'Crea tu cuenta gratis y encuentra tus fotos',
      meet: 'Conoce a',
      gear: 'Equipo',
    },
  },
  gallery: {
    title: 'Galería',
    allTags: 'Todas',
    empty: 'Aún no hay fotografías publicadas.',
    addToCart: 'Añadir al carrito',
    removeFromCart: 'Quitar del carrito',
    searchPlaceholder: 'Buscar por nombre de archivo',
    searchNoResults: 'Ninguna fotografía coincide con esa búsqueda.',
  },
  competitions: {
    title: 'Competencias',
    intro: 'Eventos deportivos cubiertos por C&C Photography. Cada galería reúne las fotografías de esa jornada.',
    empty: 'Todavía no hay competencias publicadas.',
    photoCount: '{count} fotografías',
    backToAll: 'Volver a competencias',
    allYears: 'Todos los años',
    summary: '{competitions} competencias · {photos} fotografías',
  },
  portfolio: {
    title: 'Portafolio',
    intro: 'Una selección del mejor trabajo deportivo, más allá de una sola competencia.',
    empty: 'Todavía no hay fotografías publicadas.',
  },
  detail: {
    back: 'Volver a la galería',
    prev: 'Anterior',
    next: 'Siguiente',
    photoNav: 'Navegación entre fotografías',
    enlarge: 'Ampliar: {title}',
    zoomIn: 'Acercar',
    zoomOut: 'Alejar',
    zoomReset: 'Ajustar a la pantalla',
    specs: {
      camera: 'Cámara',
      lens: 'Lente',
      iso: 'ISO',
      aperture: 'Apertura',
      shutter: 'Obturación',
      location: 'Ubicación',
    },
    buyDigital: 'Comprar archivo digital',
    downloadFree: 'Descargar gratis ({remaining} restantes)',
    downloadFreeCompetition: 'Descargar gratis',
    freeCompetitionSignedOut: 'Crea una cuenta y descarga esta fotografía gratis',
    freeCompetitionNote: 'Las fotografías de esta competencia son de descarga gratuita.',
    freeUsedUp: 'Ya usaste tus 2 descargas gratuitas.',
    freeSignedOut: 'Crea una cuenta y llévate 2 fotografías gratis',
    alreadyYours: 'Ya es tuya',
    downloadAgain: 'Descargar de nuevo',
  },
  about: {
    title: 'Acerca de C&C Photography',
    eyebrow: 'Acerca de',
    contactTitle: 'Contacto',
    contactLocation: 'Ecuador',
    contactInvite: '¿Organizas una competencia? Escríbenos para cubrirla.',
    portfolioNote: 'Del portafolio — fotografía deportiva.',
    // BORRADOR — pendiente de revisión de José. Escrito a propósito sin premios, clientes
    // ni años de experiencia: nada aquí afirma algo que no se pueda verificar.
    body: 'C&C Photography es un equipo de fotógrafos deportivos en Ecuador. Nuestro trabajo se centra en el instante decisivo: el gesto del esfuerzo y la tensión de la competencia. Cada competencia se publica como una galería propia, para que quienes participaron puedan encontrar sus fotografías. También trabajamos con atletas, clubes y marcas que buscan imágenes deportivas con carácter.',
  },
  cart: {
    title: 'Carrito',
    empty: 'Tu carrito está vacío.',
    total: 'Total',
    checkout: 'Pagar',
    digitalFile: 'Archivo digital',
    remove: 'Quitar',
    unavailable: '{count} artículo(s) ya no están disponibles y se omitieron.',
    volumeDiscount: 'Descuento por volumen — {price} por foto',
    nextTier: 'Agrega {count} foto(s) más y todas cuestan {price} cada una.',
    tierProgress: '{count} de {qty} fotografías',
    eventPack: 'Todas tus fotos de un mismo evento por {price} como máximo.',
    eventPackApplied: 'Paquete del evento — máximo {price}',
    keepShopping: 'Seguir viendo fotografías',
    trustInstant: 'Descarga en cuanto confirmemos tu pago',
    trustLinks: 'Enlaces válidos {days} día(s) y hasta {uses} descargas',
  },
  checkout: {
    steps: { cart: 'Carrito', payment: 'Pago', downloads: 'Descargas' },
    orderSummary: 'Resumen del pedido',
    total: 'Total',
    summaryEdit: 'Editar',
  },
  transfer: {
    methodTransfer: 'Transferencia bancaria',
    title: 'Pago por transferencia bancaria',
    intro: 'Transfiere exactamente {amount} a la siguiente cuenta y luego sube el comprobante. Revisamos cada transferencia a mano, así que tus descargas se activan una vez que confirmemos el depósito.',
    accountTitle: 'Datos de la cuenta',
    bank: 'Banco',
    accountType: 'Tipo de cuenta',
    accountNumber: 'Número de cuenta',
    holder: 'Titular',
    idNumber: 'Cédula',
    amount: 'Monto exacto',
    conceptHint: 'Si tu banco te deja escribir un concepto o descripción, pon el número de pedido {order}. Nos ayuda a encontrar tu transferencia más rápido.',
    copy: 'Copiar',
    copied: 'Copiado',
    uploadTitle: 'Sube tu comprobante',
    uploadHint: 'Captura de pantalla o PDF del comprobante, hasta 10 MB. Formatos: JPG, PNG, WEBP, HEIC o PDF.',
    fileLabel: 'Comprobante',
    referenceLabel: 'Número de documento o referencia (opcional)',
    referenceHint: 'El número que te dio tu banco al hacer la transferencia.',
    emailLabel: 'Correo electrónico',
    emailHint: 'Aquí te avisamos cuando verifiquemos el pago y te enviamos los enlaces de descarga.',
    submit: 'Enviar comprobante',
    submitting: 'Enviando…',
    reviewNotice: 'Las transferencias se revisan a mano, normalmente dentro de las siguientes 24 horas.',
    inReviewTitle: 'Comprobante en revisión',
    inReview: 'Recibimos tu comprobante y lo estamos verificando. Te escribiremos en cuanto confirmemos el pago y aquí mismo aparecerán tus descargas.',
    rejectedTitle: 'No pudimos verificar tu transferencia',
    rejected: 'Motivo: {reason}',
    tryAgain: 'Subir otro comprobante',
    errors: {
      RECEIPT_REQUIRED: 'Adjunta el comprobante de tu transferencia.',
      RECEIPT_TOO_LARGE: 'El archivo pesa más de 10 MB. Sube una captura o un PDF más liviano.',
      RECEIPT_TYPE_NOT_ALLOWED: 'Formato no admitido. Sube una imagen (JPG, PNG, WEBP, HEIC) o un PDF.',
      TOO_MANY_RECEIPTS: 'Ya subiste varios comprobantes para este pedido. Escríbenos y lo revisamos contigo.',
      INVALID_EMAIL: 'Ingresa un correo electrónico válido.',
      EMAIL_REQUIRED: 'Necesitamos tu correo para enviarte los enlaces de descarga.',
      ORDER_NOT_FOUND: 'No encontramos este pedido.',
      ORDER_NOT_PENDING: 'Este pedido ya no está pendiente de pago.',
      UNKNOWN: 'Algo salió mal. Inténtalo de nuevo.',
    },
  },
  order: {
    awaitingReceipt: 'Todavía no recibimos el comprobante de tu transferencia. Súbelo para que podamos activar tus descargas.',
    completePayment: 'Subir el comprobante',
    downloadsTitle: 'Tus descargas',
    download: 'Descargar',
    downloadsValidity: 'Cada enlace es válido por {days} día(s) y hasta {uses} descargas. Vuelve a esta página cuando quieras y se generará uno nuevo.',
    emailedTo: 'También enviamos {count} enlace(s) de descarga a {email}.',
    noEmail: 'Este pedido no tiene un correo asociado, así que descarga tus archivos desde aquí.',
    tracking: {
      title: 'Seguimiento',
      created: 'Pedido creado',
      receiptUploaded: 'Comprobante subido',
      awaitingPayment: 'Esperando el pago',
      noReceiptYet: 'Todavía sin comprobante',
      paymentConfirmed: 'Pago confirmado',
      released: 'Descargas activadas',
      pendingRelease: 'Al confirmar el pago',
      rejected: 'No pudimos verificar el comprobante',
    },
    methodLabel: 'Método de pago',
    methodPayphone: 'Tarjeta (Payphone)',
    methodTransfer: 'Transferencia bancaria',
  },
  email: {
    subject: 'Tu pedido #{order} — C&C Photography',
    intro: 'Gracias por tu compra. Tus archivos digitales están listos para descargar.',
    downloadsTitle: 'Tus descargas',
    download: 'Descargar',
    validity: 'Cada enlace es válido por {days} día(s) y hasta {uses} descargas.',
    total: 'Total',
    viewOrder: 'Ver tu pedido',
    footer: 'C&C Photography — Fotografía deportiva',
    transferReceived: {
      subject: 'Recibimos tu comprobante — pedido #{order}',
      intro: 'Gracias. Recibimos el comprobante de tu transferencia y lo estamos verificando.',
      body: 'Normalmente confirmamos dentro de las siguientes 24 horas. Cuando lo hagamos te enviaremos otro correo con tus enlaces de descarga, y también aparecerán en la página de tu pedido.',
    },
    transferRejected: {
      subject: 'No pudimos verificar tu transferencia — pedido #{order}',
      intro: 'Revisamos el comprobante que subiste y no pudimos confirmar el pago de este pedido.',
      reasonLabel: 'Motivo',
      retry: 'Puedes subir otro comprobante desde la página de tu pedido. Si crees que es un error, responde a este correo.',
    },
    passwordReset: {
      subject: 'Restablecer tu contraseña',
      intro: 'Recibimos una solicitud para restablecer la contraseña de tu cuenta. Abre el siguiente enlace para elegir una nueva.',
      cta: 'Elegir una nueva contraseña',
      validity: 'El enlace vence en {minutes} minutos y sirve una sola vez.',
      ignore: 'Si no fuiste tú, puedes ignorar este correo: tu contraseña actual sigue funcionando y no cambia nada hasta que uses el enlace.',
    },
  },
  account: {
    signInTitle: 'Iniciar sesión',
    registerTitle: 'Crear cuenta',
    accountTitle: 'Mi cuenta',
    name: 'Nombre',
    email: 'Correo electrónico',
    password: 'Contraseña',
    currentPassword: 'Contraseña actual',
    newPassword: 'Nueva contraseña',
    signIn: 'Iniciar sesión',
    signOut: 'Cerrar sesión',
    register: 'Crear cuenta',
    noAccount: '¿Aún no tienes cuenta?',
    haveAccount: '¿Ya tienes cuenta?',
    createOne: 'Crear una',
    profile: 'Datos personales',
    saveProfile: 'Guardar cambios',
    changePassword: 'Cambiar contraseña',
    savedProfile: 'Datos actualizados.',
    savedPassword: 'Contraseña actualizada.',
    orders: 'Mis pedidos',
    noOrders: 'Todavía no tienes pedidos.',
    freeBalance: 'Te quedan {count} descarga(s) gratuita(s)',
    freeBalanceHint: 'Se usan en cualquier fotografía, sin caducidad.',
    freeBalanceSpent: 'Ya usaste tus descargas gratuitas.',
    chooseFree: 'Elegir una foto',
    orderNumber: 'Pedido',
    date: 'Fecha',
    status: 'Estado',
    total: 'Total',
    viewOrder: 'Ver',
    passwordHint: 'Mínimo 8 caracteres.',
    heroTitle: 'Tus fotografías, cuando las necesites',
    heroBody: 'Con una cuenta guardas tus pedidos y puedes volver a descargar lo que compraste, aunque venza el enlace del correo.',
    freeOffer: 'Llévate 2 fotografías gratis',
    freeOfferHint: 'Se aplican al crear la cuenta, en la fotografía que elijas.',
    gateNotice: 'Inicia sesión o crea una cuenta para ver las fotografías y las competencias.',
    forgotLink: '¿Olvidaste tu contraseña?',
    forgotTitle: 'Restablecer contraseña',
    forgotBody: 'Escribe el correo de tu cuenta y te enviamos un enlace para elegir una contraseña nueva.',
    forgotSubmit: 'Enviar enlace',
    forgotSent: 'Si existe una cuenta con ese correo, ya enviamos el enlace.',
    forgotSentHint: 'Revisa también la carpeta de spam. El enlace vence en una hora.',
    backToSignIn: 'Volver a iniciar sesión',
    resetTitle: 'Elige una contraseña nueva',
    resetBody: 'Esta es la última parte: escribe tu contraseña nueva y podrás iniciar sesión con ella.',
    resetSubmit: 'Guardar contraseña',
    resetValidity: 'Este enlace vence en {minutes} minutos y sirve una sola vez.',
    resetDone: 'Listo, tu contraseña quedó actualizada. Inicia sesión con la nueva.',
    resetLinkInvalid: 'Este enlace ya no sirve: pudo vencer o ya se usó una vez.',
    requestNewLink: 'Pedir un enlace nuevo',
    errors: {
      INVALID_CREDENTIALS: 'Correo o contraseña incorrectos.',
      TOO_MANY_ATTEMPTS: 'Demasiados intentos. Vuelve a intentarlo en unos minutos.',
      EMAIL_TAKEN: 'Ya existe una cuenta con este correo.',
      INVALID_EMAIL: 'Ingresa un correo electrónico válido.',
      PASSWORD_TOO_SHORT: 'La contraseña debe tener al menos 8 caracteres.',
      NAME_REQUIRED: 'Ingresa tu nombre.',
      RESET_TOKEN_INVALID: 'Este enlace ya no sirve: pudo vencer o ya se usó una vez. Pide uno nuevo.',
      UNKNOWN: 'Algo salió mal. Inténtalo de nuevo.',
    },
    statuses: {
      pending: 'Pendiente de pago',
      paid: 'Pagado',
      cancelled: 'Cancelado',
      refunded: 'Reembolsado',
    },
  },
  footer: {
    rights: 'Todos los derechos reservados.',
  },
  notFound: {
    photoTitle: 'Fotografía no encontrada',
    photoBody: 'Esta fotografía ya no está disponible o el enlace es incorrecto.',
    recentTitle: 'Publicadas recientemente',
  },
};
