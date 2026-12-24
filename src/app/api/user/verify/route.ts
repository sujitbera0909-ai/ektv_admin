import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { 
  collection, query, where, getDocs, doc, updateDoc, serverTimestamp, limit 
} from 'firebase/firestore';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const userCode = searchParams.get('userCode') || searchParams.get('code');
    const macAddress = searchParams.get('macAddress') || searchParams.get('mac');

    if (!userCode && !macAddress) {
      return NextResponse.json(
        { error: 'Please provide userCode (e.g. ?userCode=A9H4) or macAddress' },
        { status: 400 }
      );
    }

    const usersRef = collection(db, 'users');
    let q;

    if (userCode) {
      q = query(usersRef, where('userCode', '==', userCode.trim().toUpperCase()), limit(1));
    } else {
      q = query(usersRef, where('macAddress', '==', macAddress!.trim().toUpperCase()), limit(1));
    }

    const snap = await getDocs(q);
    if (snap.empty) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const userDoc = snap.docs[0];
    const data = userDoc.data();

    return NextResponse.json({
      success: true,
      user: {
        id: userDoc.id,
        name: data.name,
        macAddress: data.macAddress,
        userCode: data.userCode || '',
        verifyCode: data.verifyCode || '',
        status: data.status,
        expiryDate: data.expiryDate,
        packageName: data.packageName,
        partnerCode: data.partnerCode,
      }
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Verification lookup failed' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const userCode = (body.userCode || body.code || '').trim().toUpperCase();
    const macAddress = (body.macAddress || body.mac || '').trim().toUpperCase();
    const verifyCode = (body.verifyCode || body.appVerifyCode || '').trim();

    if (!userCode && !macAddress) {
      return NextResponse.json(
        { error: 'userCode or macAddress is required to identify the user' },
        { status: 400 }
      );
    }

    if (!verifyCode) {
      return NextResponse.json(
        { error: 'verifyCode cannot be empty when app connects' },
        { status: 400 }
      );
    }

    const usersRef = collection(db, 'users');
    let q;
    if (userCode) {
      q = query(usersRef, where('userCode', '==', userCode), limit(1));
    } else {
      q = query(usersRef, where('macAddress', '==', macAddress), limit(1));
    }

    const snap = await getDocs(q);
    if (snap.empty) {
      return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
    }

    const userDoc = snap.docs[0];
    const userRef = doc(db, 'users', userDoc.id);

    await updateDoc(userRef, {
      verifyCode: verifyCode,
      lastActive: serverTimestamp(),
      ...(body.stbId ? { stbId: String(body.stbId).trim() } : {})
    });

    return NextResponse.json({
      success: true,
      message: 'App verification code successfully linked to user account',
      user: {
        id: userDoc.id,
        userCode: userDoc.data().userCode || userCode,
        verifyCode: verifyCode,
        status: userDoc.data().status
      }
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to update verify code' }, { status: 500 });
  }
}
