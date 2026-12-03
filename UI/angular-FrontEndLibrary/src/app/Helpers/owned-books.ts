import { MyBook } from '../Models/interfaces';

/** One of my books is lent out (to a friend or someone by name) */
export const isLentOut = (b: MyBook): boolean => !!b.lentTo;

/** Lent out, and the borrower says it's back: waiting for me to confirm (#85) */
export const isReturnToConfirm = (b: MyBook): boolean => isLentOut(b) && !!b.reportedReturnedDate;
