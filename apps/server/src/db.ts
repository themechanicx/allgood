import mongoose from 'mongoose';

export async function connectDb(mongoUrl: string): Promise<typeof mongoose> {
  return mongoose.connect(mongoUrl);
}

export async function disconnectDb(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
